-- Update Chiya Godam shop location to Sitapaila, Kathmandu, Nepal
UPDATE public.shop_settings
SET
  address = 'Sitapaila, Kathmandu, Nepal',
  address_ne = 'सीतापाइला, काठमाडौं, नेपाल',
  updated_at = now()
WHERE id = 1;
