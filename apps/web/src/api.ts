export class ApiError extends Error {
    constructor(
        message: string,
        public status: number,
        public fields: Record<string, string> = {},
    ) {
        super(message);
    }
}
export async function api<T>(
    path: string,
    options: RequestInit = {},
): Promise<T> {
    let response: Response;
    try {
        response = await fetch(`/api${path}`, {
            credentials: "same-origin",
            signal: AbortSignal.timeout(25000),
            ...options,
            headers: { "Content-Type": "application/json", ...options.headers },
        });
    } catch {
        throw new ApiError(
            navigator.onLine ? "No se pudo contactar con Alivía. Comprueba el resultado antes de reenviar." : "Sin conexión. Puedes conservar la edición hasta que vuelva la red.",
            0,
        );
    }
    let result;
    try { result = await response.json(); }
    catch { throw new ApiError('Respuesta no válida. El resultado de tu envío debe comprobarse antes de reintentar.', response.ok ? 0 : response.status); }
    if (!response.ok)
        throw new ApiError(
            result.error ?? "No se pudo completar la operación.",
            response.status,
            result.fields,
        );
    return result as T;
}
export const post = <T>(
    path: string,
    body: unknown,
    headers?: Record<string, string>,
) => api<T>(path, { method: "POST", body: JSON.stringify(body), headers });
