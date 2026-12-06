create table public.lister_ebay_connections (
  id uuid primary key,
  environment text not null check (environment in ('production', 'preview')),
  account_key text not null,
  encrypted_connection text not null,
  expires_at timestamptz not null
);
create index lister_ebay_connections_account_idx
  on public.lister_ebay_connections (environment, account_key);

create table public.lister_ebay_listings (
  connection_id uuid not null references public.lister_ebay_connections(id) on delete cascade,
  sku text not null,
  listing_id text not null,
  primary key (connection_id, sku)
);

alter table public.lister_ebay_connections enable row level security;
alter table public.lister_ebay_listings enable row level security;
revoke all on public.lister_ebay_connections, public.lister_ebay_listings from anon, authenticated;
grant select, insert, update, delete
  on public.lister_ebay_connections, public.lister_ebay_listings to service_role;
