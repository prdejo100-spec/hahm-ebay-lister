-- Preserve the existing listing records and allow multiple items per SKU.
alter table public.lister_ebay_listings
  add column draft_id text,
  drop constraint lister_ebay_listings_pkey,
  add primary key (connection_id, listing_id);
