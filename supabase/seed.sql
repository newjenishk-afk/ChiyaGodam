-- Chiya Godam Seed Data (Production Initial Catalog)
-- Safe to run multiple times (idempotent).

INSERT INTO public.shop_settings (id, shop_name, shop_name_ne, address, phone)
VALUES (1, 'Chiya Godam', 'चिया गोदाम', 'Patan Durbar Road, Lalitpur, Nepal', '+977 1-5520148')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.restaurant_tables (code, name, name_ne, seats) VALUES
  ('01', 'Table 01', 'टेबल ०१', 4),
  ('02', 'Table 02', 'टेबल ०२', 4),
  ('03', 'Table 03', 'टेबल ०३', 4),
  ('04', 'Table 04', 'टेबल ०४', 4),
  ('05', 'Table 05', 'टेबल ०५', 2),
  ('06', 'Table 06', 'टेबल ०६', 2),
  ('07', 'Table 07', 'टेबल ०७', 6)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.categories (name, name_ne, sort_order)
SELECT v.name, v.name_ne, v.sort_order
FROM (VALUES
  ('Tea', 'चिया', 1),
  ('Special Items', 'विशेष परिकार', 2),
  ('Coffee', 'कफी', 3),
  ('Cold Drinks', 'चिसो पेय', 4),
  ('Snacks', 'खाजा', 5),
  ('Breakfast', 'बिहानी नास्ता', 6)
) AS v(name, name_ne, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.name = v.name);

INSERT INTO public.products (
  category_id, name, name_ne, description, description_ne,
  price_paisa, image_url, visual_key, is_featured, supports_tea_options, supports_sugar_options, sort_order
)
SELECT
  c.id, v.name, v.name_ne, v.description, v.description_ne,
  v.price_paisa, v.image_url, v.visual_key, v.is_featured, v.supports_tea, v.supports_sugar, v.sort_order
FROM (VALUES
  ('Tea', 'Milk Tea', 'दूध चिया', 'Classic Nepali dudh chiya simmered with whole milk and Ilam black leaves.', 'इलामको चियापत्ती र ताजा दूधमा उमालिएको क्लासिक नेपाली दूध चिया।', 3000, '/src/assets/images/milk_tea_1798696604119.jpg', 'milk_tea', true, true, true, 1),
  ('Tea', 'Black Tea', 'कालो चिया', 'Clean, aromatic loose-leaf Ilam black tea brewed bright and smooth.', 'इलामको सुगन्धित कालो चिया, हल्का र ताजा स्वादमा।', 2000, NULL, 'black_tea', false, true, true, 2),
  ('Tea', 'Masala Tea', 'मसला चिया', 'House blend of green cardamom, cinnamon, cloves, and crushed ginger.', 'सुकुमेल, दालचिनी, ल्वाङ र अदुवा मिसाइएको सुगन्धित मसला चिया।', 5000, '/src/assets/images/masala_tea_1798696604996.jpg', 'masala_tea', true, true, true, 3),
  ('Tea', 'Lemon Tea', 'कागती चिया', 'Zesty fresh Nepali lemon infused with light black tea.', 'ताजा कागतीको रस मिसाइएको स्फूर्तिदायक कालो चिया।', 4000, NULL, 'lemon_tea', false, false, true, 4),
  ('Tea', 'Ginger Tea', 'अदुवा चिया', 'Warming freshly pounded ginger steeped slowly in sweet milk tea.', 'ताजा पिसेको अदुवासहित न्यानो दूध चिया।', 4000, NULL, 'ginger_tea', false, true, true, 5),
  ('Special Items', 'Matka Tea', 'मटका चिया', 'Slow-reduced smoky masala milk tea poured into a warm clay matka cup.', 'माटोको तातो मटकामा पस्किएको गाढा र सुगन्धित विशेष चिया।', 8000, '/src/assets/images/matka_tea_1798696605509.jpg', 'matka_tea', true, true, true, 6),
  ('Coffee', 'Black Coffee', 'कालो कफी', 'Freshly brewed medium-roast Himalayan Arabica black coffee.', 'नेपाली अराबिका कफीको ताजा कालो कफी।', 8000, NULL, 'black_coffee', false, false, true, 7),
  ('Coffee', 'Milk Coffee', 'दूध कफी', 'Smooth Nepali Arabica espresso folded with hot velvety milk.', 'तातो र क्रिमी दूधमा बनाइएको नेपाली दूध कफी।', 10000, NULL, 'milk_coffee', true, false, true, 8),
  ('Cold Drinks', 'Cold Coffee', 'कोल्ड कफी', 'Chilled blended milk coffee topped with light froth.', 'बरफ र दूधसँग ब्लेंड गरिएको चिसो कफी।', 15000, NULL, 'cold_coffee', false, false, true, 9),
  ('Cold Drinks', 'Mineral Water', 'मिनरल वाटर', 'Sealed 1L chilled purified drinking water bottle.', 'सिल गरिएको १ लिटर सफा पिउने पानी।', 2500, NULL, 'mineral_water', false, false, false, 10),
  ('Snacks', 'Samosa Plate', 'समोसा प्लेट', 'Two crisp spiced potato samosas served with mint and tomato achar.', 'दुई वटा तात्तातो समोसा र पुदिना-गोलभेडाको अचार।', 5000, '/src/assets/images/samosa_plate_1798696604484.jpg', 'samosa_plate', true, false, false, 11),
  ('Snacks', 'Cookies', 'बिस्कुट / कुकिज', 'House-baked butter tea cookies, crisp and lightly sweet.', 'चियासँग खानका लागि ताजा बेक गरिएको बटर कुकिज।', 2500, NULL, 'cookies', false, false, false, 12),
  ('Snacks', 'Bun Maska', 'बन मस्का', 'Soft toasted sweet bun generously layered with whipped butter.', 'नरम सेकेको बनमा ताजा मक्खन लगाइएको।', 6000, NULL, 'bun_maska', false, false, false, 13),
  ('Breakfast', 'Sel Roti', 'सेल रोटी', 'Golden crispy Nepali ring bread made from lightly sweetened rice batter.', 'चामलको पिठोबाट बनाइएको ताजा र कुरकुरा नेपाली सेल रोटी।', 3000, '/src/assets/images/sel_roti_1798696606347.jpg', 'sel_roti', true, false, false, 14)
) AS v(cat_name, name, name_ne, description, description_ne, price_paisa, image_url, visual_key, is_featured, supports_tea, supports_sugar, sort_order)
JOIN public.categories c ON c.name = v.cat_name
WHERE NOT EXISTS (SELECT 1 FROM public.products p WHERE p.name = v.name);
