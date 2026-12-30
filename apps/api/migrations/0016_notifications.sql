-- 0016: Sistema de notificaciones in-app y preferencias por rol dentro del esquema identity.
-- Al vivir en el esquema identity, el rol restringido alivia_app recibe permisos mínimos
-- automáticamente vía actualizar.sh sin requerir cambios manuales de esquema en producción.

CREATE TABLE IF NOT EXISTS identity.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES identity.users ON DELETE CASCADE,
  role_scope text NOT NULL CHECK (role_scope IN ('COM', 'ONG', 'BRI', 'ADMIN', 'PENDING')),
  organization_id uuid REFERENCES org.organizations ON DELETE SET NULL,
  category text NOT NULL CHECK (
    category IN (
      'newRequests',
      'supportUpdates',
      'deliveryUpdates',
      'incidents',
      'availablePickups',
      'handoffs',
      'admissions',
      'accountUpdates'
    )
  ),
  tone text NOT NULL DEFAULT 'info' CHECK (tone IN ('info', 'success', 'warning', 'urgent')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 180),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 400),
  href text NOT NULL CHECK (href LIKE '/%' AND href NOT LIKE '//%'),
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON identity.notifications (user_id, created_at DESC, id);

CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
  ON identity.notifications (user_id, role_scope, created_at DESC)
  WHERE read_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_user_dedupe_unread_idx
  ON identity.notifications (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL AND read_at IS NULL;

CREATE TABLE IF NOT EXISTS identity.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES identity.users ON DELETE CASCADE,
  categories jsonb NOT NULL DEFAULT '{}'::jsonb,
  departments text[] NOT NULL DEFAULT '{}'::text[],
  email_enabled boolean NOT NULL DEFAULT false,
  email_address text,
  email_mode text NOT NULL DEFAULT 'smart' CHECK (email_mode IN ('smart', 'daily', 'direct_only', 'off')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
