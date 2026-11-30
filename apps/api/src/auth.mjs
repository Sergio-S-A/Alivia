import { readFileSync, existsSync } from "node:fs";
import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

function scryptAsync(password, salt, keylen) {
    return new Promise((resolveHash, rejectHash) => {
        scrypt(password, salt, keylen, (error, derivedKey) => {
            if (error) rejectHash(error);
            else resolveHash(derivedKey);
        });
    });
}

export const defaultCleanDirectory = fileURLToPath(new URL('../../../.local/operation', import.meta.url));
export const useCleanDefault = !process.env.RETO21_DATA_DIR && !['demo', 'development'].includes(process.env.RETO21_MODE) && existsSync(`${defaultCleanDirectory}/state.sqlite`);
export const defaultDataDirectory = resolve(process.env.RETO21_DATA_DIR || (useCleanDefault ? defaultCleanDirectory : fileURLToPath(new URL('../../../.local', import.meta.url))));

export const operationalMode =
    useCleanDefault ||
    process.env.RETO21_MODE === "operation" ||
    (process.env.NODE_ENV === "production" &&
        process.env.RETO21_MODE !== "demo");

export function assertRuntimeMode(mode = process.env.RETO21_MODE) {
    if (mode && !['development', 'demo', 'operation'].includes(mode))
        throw new Error('RETO21_MODE debe ser development, demo u operation.');
}

export function passwordRecord(password) {
    if (
        typeof password !== "string" ||
        password.length < 12 ||
        password.length > 128
    )
        throw new Error("Usa una contraseña de 12 a 128 caracteres.");
    const salt = randomBytes(16).toString("hex");
    return {
        salt,
        passwordHash: scryptSync(password, salt, 64).toString("hex"),
    };
}
export async function passwordRecordAsync(password) {
    if (
        typeof password !== "string" ||
        password.length < 12 ||
        password.length > 128
    )
        throw new Error("Usa una contraseña de 12 a 128 caracteres.");
    const salt = randomBytes(16).toString("hex");
    return {
        salt,
        passwordHash: (await scryptAsync(password, salt, 64)).toString("hex"),
    };
}
export function readAccounts(path, users) {
    if (!existsSync(path))
        throw new Error(
            "Configura cuentas propias con npm run cuentas:configurar antes de iniciar el modo de operación.",
        );
    return configuredUsers(JSON.parse(readFileSync(path, "utf8")), users);
}
export function configuredUsers(accounts, users) {
    const ids = new Set(),
        emails = new Set();
    if (!Array.isArray(accounts) || !accounts.length)
        throw new Error("El archivo de cuentas está vacío.");
    for (const a of accounts) {
        if (
            !users.some((u) => u.id === a.userId) ||
            ids.has(a.userId) ||
            (a.email != null && (emails.has(a.email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email))) ||
            (a.email == null && users.find(u => u.id === a.userId)?.identityVersion !== 1) ||
            !/^[a-f0-9]{128}$/.test(a.passwordHash) ||
            !/^[a-f0-9]{32}$/.test(a.salt)
        )
            throw new Error("Configuración de cuentas inválida.");
        ids.add(a.userId);
        if (a.email != null) emails.add(a.email);
    }
    return users.map((u) => {
        const a = accounts.find((a) => a.userId === u.id);
        return a
            ? {
                  ...u,
                  email: a.email,
                  salt: a.salt,
                  passwordHash: a.passwordHash,
                  active: u.active && a.active !== false,
              }
            : { ...u, active: false };
    });
}
export function validPassword(user, password) {
    if (typeof password !== "string" || password.length > 128) return false;
    const candidate = scryptSync(password, user?.salt || "missing-account", 64);
    return Boolean(
        user?.active && typeof user.passwordHash === 'string' && /^[a-f0-9]{128}$/.test(user.passwordHash) &&
        timingSafeEqual(candidate, Buffer.from(user.passwordHash, "hex")),
    );
}
export async function validPasswordAsync(user, password) {
    if (typeof password !== "string" || password.length > 128) return false;
    const candidate = await scryptAsync(password, user?.salt || "missing-account", 64);
    return Boolean(
        user?.active && typeof user.passwordHash === 'string' && /^[a-f0-9]{128}$/.test(user.passwordHash) &&
        timingSafeEqual(candidate, Buffer.from(user.passwordHash, "hex")),
    );
}
