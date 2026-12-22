# Captured source responses

Real responses from `api-open.data.gov.sg/v2/real-time/api`, saved unmodified on 2026-12-21 (Singapore Open Data
Licence). `lightning-record-2025-11-20.json` is one record from `weather?api=lightning&date=2025-11-20T15:00:00`,
kept because every live lightning response that day was empty.

`flood-alerts-2026-12-01.json` holds the two non-empty flood records of 2026-12-01 (PUB's Pesawat Drive alert and its
cancellation), taken from `weather/flood-alerts?date=2026-12-01` and put back into one envelope.

They are reference material for writing the Zod schemas in Phase 2. They are not current readings and must never be served
to users as data.
