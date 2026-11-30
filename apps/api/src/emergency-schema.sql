CREATE TABLE IF NOT EXISTS coordinationAccesses (
    id TEXT PRIMARY KEY NOT NULL CHECK(id = json_extract(data, '$.id')),
    ordinal INTEGER NOT NULL,
    data TEXT NOT NULL CHECK(json_valid(data)),
    user_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.userId')) VIRTUAL NOT NULL UNIQUE REFERENCES users(id),
    active INTEGER GENERATED ALWAYS AS (json_extract(data, '$.active')) VIRTUAL NOT NULL CHECK(active IN (0,1)),
    version INTEGER GENERATED ALWAYS AS (json_extract(data, '$.version')) VIRTUAL NOT NULL CHECK(version >= 1)
) STRICT;
