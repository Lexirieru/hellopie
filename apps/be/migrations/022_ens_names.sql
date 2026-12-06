-- ENS names on Ethereum Sepolia (src/ens.ts): one `<owner>.hellopie.eth` per user (with its own subname registry) and
-- one `<mind>.<owner>.hellopie.eth` per Mind (with its own resolver, so the Mind's key can edit only its own records).
create table ens_owner_names (
  user_id text primary key references users (id) on delete cascade,
  label text not null unique,
  registry text not null,
  created_at timestamptz not null default now()
);

create table mind_ens (
  mind_id text primary key references minds (id) on delete cascade,
  name text not null unique,
  resolver text not null,
  owner_label text not null,
  mind_label text not null,
  tx_hash text not null,
  created_at timestamptz not null default now()
);
