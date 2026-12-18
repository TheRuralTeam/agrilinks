BEGIN;

-- Remove only redundant FK aliases after verifying that the retained and
-- removed constraints enforce exactly the same relationship and actions.
-- No rows or referenced records are changed by this migration.
DO $migration$
DECLARE
  v_pair record;
  v_relation oid;
  v_keep oid;
  v_drop oid;
  v_equivalent boolean;
BEGIN
  FOR v_pair IN
    SELECT *
    FROM (VALUES
      ('public', 'agent_referrals', 'agent_referrals_agent_id_fkey', 'fk_agent_referrals_agent'),
      ('public', 'agent_referrals', 'agent_referrals_referred_user_id_fkey', 'fk_agent_referrals_referred_user'),
      ('public', 'commissions', 'commissions_transaction_id_fkey', 'fk_commissions_transaction'),
      ('public', 'messages', 'messages_conversation_id_fkey', 'fk_messages_conversation'),
      ('public', 'messages', 'messages_receiver_id_fkey', 'fk_messages_receiver'),
      ('public', 'messages', 'messages_sender_id_fkey', 'fk_messages_sender'),
      ('public', 'orders', 'orders_pre_order_id_fkey', 'fk_orders_pre_order'),
      ('public', 'orders', 'orders_product_id_fkey', 'fk_orders_product'),
      ('public', 'orders', 'orders_user_id_fkey', 'fk_orders_user'),
      ('public', 'pre_orders', 'pre_orders_product_id_fkey', 'fk_pre_orders_product'),
      ('public', 'pre_orders', 'pre_orders_user_id_fkey', 'fk_pre_orders_user'),
      ('public', 'product_comments', 'product_comments_product_id_fkey', 'fk_product_comments_product'),
      ('public', 'product_likes', 'product_likes_product_id_fkey', 'fk_product_likes_product'),
      ('public', 'products', 'products_user_id_fkey', 'fk_products_user'),
      ('public', 'transactions', 'transactions_wallet_id_fkey', 'fk_transactions_wallet')
    ) AS pairs(schema_name, table_name, keep_name, drop_name)
  LOOP
    SELECT c.oid
      INTO v_relation
    FROM pg_class AS c
    JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = v_pair.schema_name
      AND c.relname = v_pair.table_name
      AND c.relkind IN ('r', 'p');

    IF v_relation IS NULL THEN
      RAISE EXCEPTION 'Expected relation %.% does not exist',
        v_pair.schema_name, v_pair.table_name;
    END IF;

    SELECT con.oid
      INTO v_keep
    FROM pg_constraint AS con
    WHERE con.conrelid = v_relation
      AND con.conname = v_pair.keep_name
      AND con.contype = 'f';

    SELECT con.oid
      INTO v_drop
    FROM pg_constraint AS con
    WHERE con.conrelid = v_relation
      AND con.conname = v_pair.drop_name
      AND con.contype = 'f';

    IF v_keep IS NULL AND v_drop IS NOT NULL THEN
      -- A clean replay may contain only the legacy alias. Preserve the FK
      -- semantics while normalizing its name to the canonical constraint.
      EXECUTE format(
        'ALTER TABLE %I.%I RENAME CONSTRAINT %I TO %I',
        v_pair.schema_name, v_pair.table_name, v_pair.drop_name, v_pair.keep_name
      );
    ELSIF v_keep IS NULL AND v_drop IS NULL THEN
      -- Some historical production-only constraints are not recreated by
      -- the current baseline. Do not invent an FK in a clean database.
      CONTINUE;
    ELSIF v_keep IS NOT NULL AND v_drop IS NOT NULL THEN
      SELECT
        keep_con.conkey = drop_con.conkey
        AND keep_con.confrelid = drop_con.confrelid
        AND keep_con.confkey = drop_con.confkey
        AND keep_con.confupdtype = drop_con.confupdtype
        AND keep_con.confdeltype = drop_con.confdeltype
        AND keep_con.confmatchtype = drop_con.confmatchtype
        AND keep_con.condeferrable = drop_con.condeferrable
        AND keep_con.condeferred = drop_con.condeferred
        AND keep_con.convalidated = drop_con.convalidated
        AND pg_get_constraintdef(keep_con.oid, true) =
            pg_get_constraintdef(drop_con.oid, true)
      INTO v_equivalent
      FROM pg_constraint AS keep_con
      JOIN pg_constraint AS drop_con ON drop_con.oid = v_drop
      WHERE keep_con.oid = v_keep;

      IF NOT coalesce(v_equivalent, false) THEN
        RAISE EXCEPTION 'FK constraints % and % on %.% are not equivalent; refusing to drop',
          v_pair.keep_name, v_pair.drop_name,
          v_pair.schema_name, v_pair.table_name;
      END IF;

      EXECUTE format(
        'ALTER TABLE %I.%I DROP CONSTRAINT %I',
        v_pair.schema_name, v_pair.table_name, v_pair.drop_name
      );
    END IF;
  END LOOP;
END
$migration$;

COMMIT;
