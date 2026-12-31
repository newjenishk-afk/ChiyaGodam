# Chiya Godam Architecture

## Data Modes
1. **`shared-demo` (active default)**: Express + WebSocket (`ws`) + atomic persistent JSON store (`.data/chiya-godam-store.json`) for real multi-device and multi-tab communication without credentials. Payments are labeled simulated; free-text notes are disabled; credit references require 3-digit guest numbers.
2. **`demo`**: Local browser-only `localStorage` mode for offline exploration.
3. **`supabase`**: Production adapter targeting Supabase PostgreSQL (`supabase/migrations/0001_initial_schema.sql`), Auth, RLS, Realtime, and Edge Functions. Fails explicitly if env credentials are missing.

## Entity Relationship Diagram
```mermaid
erDiagram
  restaurant_tables ||--o{ table_sessions : hosts
  table_sessions ||--o{ orders : groups
  guest_sessions ||--o{ orders : submits
  guest_sessions ||--o{ waiter_requests : raises
  orders ||--|{ order_items : contains
  order_items ||--o{ order_item_options : customizes
  table_sessions ||--o| bills : settles_into
  bills ||--|{ bill_items : freezes
  bills ||--o| payments : paid_by
  bills ||--o| customer_credits : credited_as
  customer_credits ||--o| payments : collected_by
  categories ||--o{ products : organizes
  profiles ||--o{ activity_logs : records
```
