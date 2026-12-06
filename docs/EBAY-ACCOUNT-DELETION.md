# eBay Marketplace Account Deletion

The managed eBay connection stores the encrypted OAuth refresh token and listing
IDs in Supabase. The browser receives an opaque session handle in its HTTP-only
cookie. An authenticated eBay deletion notification removes the matching
account's connection rows and their listing IDs. This affects data stored by the
Listing Writer. It does not end listings on eBay.

## Configure the deployment

1. Apply `supabase/migrations/20261206000000_ebay_connections.sql` to the
   private Supabase project used by this app.
2. Set the following server environment variables in the Vercel project, then
   redeploy. Background batch processing does not need to be enabled.

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SECRET_KEY` | Server-only Supabase secret key |
| `SESSION_SECRET` | Existing random session secret, or a new random value of at least 32 characters |
| `EBAY_MANAGED_CONNECTIONS` | `true` |
| `EBAY_DELETION_ENDPOINT_URL` | Exact public app URL plus `/api/ebay/account-deletion` |
| `EBAY_DELETION_VERIFICATION_TOKEN` | A random secret of 32–80 letters, digits, underscores or hyphens |

3. On the eBay Developer dashboard, enter the exact endpoint URL and the same
   verification token on the Marketplace Account Deletion page. Save and send
   a test notification. Confirm the endpoint is publicly reachable by eBay and
   the test succeeds before relying on the integration.
4. Connect the seller account again. The managed flow needs eBay's
   `commerce.identity.readonly` scope to match the immutable user ID in a
   deletion notification. Verify that the Production keyset grants that scope
   and that the deployed app can retrieve the connected seller's user ID.

Existing browser-held OAuth cookies need a new connection. Existing saved
listing IDs are cleared from the workspace when that browser opens the managed
app. A server deployment cannot erase an older browser's offline storage. If
this app previously connected to eBay, clear any old copies on devices that
used it and rotate the previous session secret before enabling managed mode.
If background batches were enabled under the old setup, also retire old
background batches that contain the previous encrypted connection.

Test the production integration with eBay and Supabase before treating the
setup as live. Keep the deployment on managed mode after subscribing so the
notification route and connection store operate together.
