CREATE TABLE loginAliases (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
    user_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.userId')) VIRTUAL NOT NULL REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED,
    access_type TEXT GENERATED ALWAYS AS (json_extract(data, '$.accessType')) VIRTUAL NOT NULL CHECK(access_type IN ('ADMIN','COM','ONG','BRI','DC')),
    username TEXT GENERATED ALWAYS AS (json_extract(data, '$.username')) VIRTUAL NOT NULL CHECK(length(username) BETWEEN 3 AND 32 AND username = lower(trim(username)) AND username NOT GLOB '*[^a-z0-9._-]*' AND substr(username,1,1) GLOB '[a-z0-9]'),
    UNIQUE(access_type, username), UNIQUE(user_id, access_type)
) STRICT;
