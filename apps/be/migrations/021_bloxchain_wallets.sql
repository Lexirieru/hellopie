-- Mind wallets are Bloxchain governed accounts. One row per Mind in mind_agent_wallets, columns reused:
--   address              the governed account (null while setup is pending: the owner has not minted or linked it yet)
--   session_public_key   the address of the Mind's own key, the only wallet in the account's HELLOPIE_MIND role
--   session_ciphertext   that key, encrypted like secrets (AAD `session:{mindId}`)
--   permissions          { caps: [{ token, symbol, limit, period }], reviewOver: { <symbol>: units } } (enforced here)
--   grant_tx             the role batch transaction that granted the Mind's key
-- `setup` holds the unsigned configuration steps the owner is signing (meta-transactions, bigints as "123n").
alter table mind_agent_wallets alter column address drop not null;
alter table mind_agent_wallets add column status text not null default 'active' check (status in ('pending', 'active'));
alter table mind_agent_wallets add column setup jsonb;

-- Review before settle: a payment over the review threshold waits on chain as a time-locked request (review_tx_id)
-- until the owner approves (sent) or cancels (canceled) it.
alter table agent_payments drop constraint agent_payments_status_check;
alter table agent_payments add constraint agent_payments_status_check
  check (status in ('pending', 'sent', 'failed', 'limit_exceeded', 'not_allowed', 'pending_review', 'canceled'));
alter table agent_payments add column review_tx_id numeric(78, 0);
alter table agent_payments add column review jsonb;
