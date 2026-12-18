BEGIN;

-- Reconcile canonical FK contracts found in the live production catalog.
-- Existing equivalent aliases are renamed/dropped; missing constraints are
-- recreated only from the verified production relationship definitions.
DO $migration$
DECLARE
  v_pair record;
  v_relation oid;
  v_referenced_relation oid;
  v_local_attnum smallint;
  v_referenced_attnum smallint;
  v_keep oid;
  v_drop oid;
  v_valid boolean;
  v_delete_code "char";
  v_constraint oid;
BEGIN
  FOR v_pair IN
    SELECT *
    FROM (VALUES
      ('agent_referrals', 'agent_id', 'agent_referrals_agent_id_fkey', 'fk_agent_referrals_agent', 'users', 'id', 'CASCADE'),
      ('agent_referrals', 'referred_user_id', 'agent_referrals_referred_user_id_fkey', 'fk_agent_referrals_referred_user', 'users', 'id', 'CASCADE'),
      ('commissions', 'transaction_id', 'commissions_transaction_id_fkey', 'fk_commissions_transaction', 'transactions', 'id', 'CASCADE'),
      ('messages', 'conversation_id', 'messages_conversation_id_fkey', 'fk_messages_conversation', 'conversations', 'id', 'CASCADE'),
      ('messages', 'receiver_id', 'messages_receiver_id_fkey', 'fk_messages_receiver', 'users', 'id', 'CASCADE'),
      ('messages', 'sender_id', 'messages_sender_id_fkey', 'fk_messages_sender', 'users', 'id', 'CASCADE'),
      ('orders', 'pre_order_id', 'orders_pre_order_id_fkey', 'fk_orders_pre_order', 'pre_orders', 'id', 'SET NULL'),
      ('orders', 'product_id', 'orders_product_id_fkey', 'fk_orders_product', 'products', 'id', 'CASCADE'),
      ('orders', 'user_id', 'orders_user_id_fkey', 'fk_orders_user', 'users', 'id', 'CASCADE'),
      ('pre_orders', 'product_id', 'pre_orders_product_id_fkey', 'fk_pre_orders_product', 'products', 'id', 'CASCADE'),
      ('pre_orders', 'user_id', 'pre_orders_user_id_fkey', 'fk_pre_orders_user', 'users', 'id', 'CASCADE'),
      ('product_comments', 'product_id', 'product_comments_product_id_fkey', 'fk_product_comments_product', 'products', 'id', 'CASCADE'),
      ('product_likes', 'product_id', 'product_likes_product_id_fkey', 'fk_product_likes_product', 'products', 'id', 'CASCADE'),
      ('products', 'user_id', 'products_user_id_fkey', 'fk_products_user', 'users', 'id', 'CASCADE'),
      ('transactions', 'wallet_id', 'transactions_wallet_id_fkey', 'fk_transactions_wallet', 'wallets', 'id', 'CASCADE')
    ) AS pairs(table_name, column_name, keep_name, drop_name, referenced_table, referenced_column, delete_action)
  LOOP
    SELECT c.oid INTO v_relation
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_pair.table_name
      AND c.relkind IN ('r', 'p');

    SELECT c.oid INTO v_referenced_relation
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_pair.referenced_table
      AND c.relkind IN ('r', 'p');

    IF v_relation IS NULL OR v_referenced_relation IS NULL THEN
      RAISE EXCEPTION 'Expected FK relation public.% -> public.% is missing',
        v_pair.table_name, v_pair.referenced_table;
    END IF;

    SELECT attnum INTO v_local_attnum
    FROM pg_attribute
    WHERE attrelid = v_relation AND attname = v_pair.column_name
      AND attnum > 0 AND NOT attisdropped;

    SELECT attnum INTO v_referenced_attnum
    FROM pg_attribute
    WHERE attrelid = v_referenced_relation AND attname = v_pair.referenced_column
      AND attnum > 0 AND NOT attisdropped;

    IF v_local_attnum IS NULL OR v_referenced_attnum IS NULL THEN
      RAISE EXCEPTION 'Expected FK columns for public.% are missing', v_pair.table_name;
    END IF;

    v_delete_code := CASE v_pair.delete_action
      WHEN 'CASCADE' THEN 'c'
      WHEN 'SET NULL' THEN 'n'
      ELSE NULL
    END;

    IF v_delete_code IS NULL THEN
      RAISE EXCEPTION 'Unsupported FK delete action %', v_pair.delete_action;
    END IF;

    SELECT oid INTO v_keep
    FROM pg_constraint
    WHERE conrelid = v_relation AND conname = v_pair.keep_name AND contype = 'f';

    SELECT oid INTO v_drop
    FROM pg_constraint
    WHERE conrelid = v_relation AND conname = v_pair.drop_name AND contype = 'f';

    IF v_keep IS NOT NULL AND v_drop IS NOT NULL THEN
      FOREACH v_constraint IN ARRAY ARRAY[v_keep, v_drop]
      LOOP
        SELECT
          con.conkey = ARRAY[v_local_attnum]::smallint[]
          AND con.confrelid = v_referenced_relation
          AND con.confkey = ARRAY[v_referenced_attnum]::smallint[]
          AND con.confupdtype = 'a'
          AND con.confdeltype = v_delete_code
          AND con.confmatchtype = 's'
          AND NOT con.condeferrable
          AND NOT con.condeferred
          AND con.convalidated
        INTO v_valid
        FROM pg_constraint con
        WHERE con.oid = v_constraint;

        IF NOT coalesce(v_valid, false) THEN
          RAISE EXCEPTION 'FK % on public.% does not match the verified contract',
            CASE WHEN v_constraint = v_keep THEN v_pair.keep_name ELSE v_pair.drop_name END,
            v_pair.table_name;
        END IF;
      END LOOP;

      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I',
        v_pair.table_name, v_pair.drop_name);

    ELSIF v_keep IS NULL AND v_drop IS NOT NULL THEN
      SELECT
        con.conkey = ARRAY[v_local_attnum]::smallint[]
        AND con.confrelid = v_referenced_relation
        AND con.confkey = ARRAY[v_referenced_attnum]::smallint[]
        AND con.confupdtype = 'a'
        AND con.confdeltype = v_delete_code
        AND con.confmatchtype = 's'
        AND NOT con.condeferrable
        AND NOT con.condeferred
        AND con.convalidated
      INTO v_valid
      FROM pg_constraint con
      WHERE con.oid = v_drop;

      IF NOT coalesce(v_valid, false) THEN
        RAISE EXCEPTION 'Legacy FK % on public.% does not match the verified contract',
          v_pair.drop_name, v_pair.table_name;
      END IF;

      EXECUTE format('ALTER TABLE public.%I RENAME CONSTRAINT %I TO %I',
        v_pair.table_name, v_pair.drop_name, v_pair.keep_name);

    ELSIF v_keep IS NOT NULL THEN
      SELECT
        con.conkey = ARRAY[v_local_attnum]::smallint[]
        AND con.confrelid = v_referenced_relation
        AND con.confkey = ARRAY[v_referenced_attnum]::smallint[]
        AND con.confupdtype = 'a'
        AND con.confdeltype = v_delete_code
        AND con.confmatchtype = 's'
        AND NOT con.condeferrable
        AND NOT con.condeferred
        AND con.convalidated
      INTO v_valid
      FROM pg_constraint con
      WHERE con.oid = v_keep;

      IF NOT coalesce(v_valid, false) THEN
        RAISE EXCEPTION 'Canonical FK % on public.% does not match the verified contract',
          v_pair.keep_name, v_pair.table_name;
      END IF;

    ELSE
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I (%I) ON DELETE %s',
        v_pair.table_name, v_pair.keep_name, v_pair.column_name,
        v_pair.referenced_table, v_pair.referenced_column, v_pair.delete_action
      );
    END IF;
  END LOOP;
END
$migration$;

COMMIT;
