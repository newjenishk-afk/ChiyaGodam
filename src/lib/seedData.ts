import type { StoreState, Category, Product, RestaurantTable, Profile, ShopSettings } from '../types/domain';
import { rupeesToPaisa } from './money';
import { toNepaliDigits } from './dates';

export const HERO_IMAGE_URL = '/src/assets/images/hero_chiya_pour_1798696606089.jpg';

const PRODUCT_IMAGES: Record<string, string> = {
  milk_tea: '/src/assets/images/milk_tea_1798696604119.jpg',
  masala_tea: '/src/assets/images/masala_tea_1798696604996.jpg',
  matka_tea: '/src/assets/images/matka_tea_1798696605509.jpg',
  samosa_plate: '/src/assets/images/samosa_plate_1798696604484.jpg',
  sel_roti: '/src/assets/images/sel_roti_1798696606347.jpg',
};

export function generateSecureToken(length = 24): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function createInitialSeedState(): StoreState {
  const now = new Date().toISOString();

  const shop: ShopSettings = {
    shopName: 'Chiya Godam',
    shopNameNe: 'चिया गोदाम',
    tagline: 'Slow-brewed Himalayan tea, warm snacks, and honest hospitality.',
    taglineNe: 'हिमाली चिया, ताजा खाजा र न्यानो आतिथ्य।',
    address: 'Patan Durbar Road, Lalitpur, Nepal',
    addressNe: 'पाटन दरबार रोड, ललितपुर, नेपाल',
    phone: '+977 1-5520148',
    openingHours: '06:30 AM – 08:30 PM',
    currency: 'NPR',
    defaultLanguage: 'en',
    taxEnabled: false,
    vatRateBps: 1300,
    serviceEnabled: false,
    serviceRateBps: 1000,
    merchantQrUrl: '',
    logoUrl: '/icon.svg',
    receiptFooter: 'Thank you for visiting Chiya Godam. See you over the next cup!',
    receiptFooterNe: 'चिया गोदाम आउनुभएकोमा धन्यवाद। अर्को कपमा फेरि भेटौंला!',
    soundEnabled: false,
    publicOrigin: '',
    shopOpen: true,
    onlineOrderingEnabled: true,
    demoClockOffsetDays: 0,
    updatedAt: now,
  };

  const categories: Category[] = [
    { id: 'cat-tea', name: 'Tea', nameNe: 'चिया', sortOrder: 1, isActive: true, isArchived: false, createdAt: now, updatedAt: now },
    { id: 'cat-special', name: 'Special Items', nameNe: 'विशेष परिकार', sortOrder: 2, isActive: true, isArchived: false, createdAt: now, updatedAt: now },
    { id: 'cat-coffee', name: 'Coffee', nameNe: 'कफी', sortOrder: 3, isActive: true, isArchived: false, createdAt: now, updatedAt: now },
    { id: 'cat-cold', name: 'Cold Drinks', nameNe: 'चिसो पेय', sortOrder: 4, isActive: true, isArchived: false, createdAt: now, updatedAt: now },
    { id: 'cat-snacks', name: 'Snacks', nameNe: 'खाजा', sortOrder: 5, isActive: true, isArchived: false, createdAt: now, updatedAt: now },
    { id: 'cat-breakfast', name: 'Breakfast', nameNe: 'बिहानी नास्ता', sortOrder: 6, isActive: true, isArchived: false, createdAt: now, updatedAt: now },
  ];

  const rawProducts: Array<{
    id: string;
    categoryId: string;
    name: string;
    nameNe: string;
    description: string;
    descriptionNe: string;
    priceRs: number;
    visualKey: string;
    isFeatured: boolean;
    supportsTeaOptions: boolean;
    supportsSugarOptions: boolean;
  }> = [
    {
      id: 'prod-milk-tea',
      categoryId: 'cat-tea',
      name: 'Milk Tea',
      nameNe: 'दूध चिया',
      description: 'Classic Nepali dudh chiya simmered with whole milk and Ilam black leaves.',
      descriptionNe: 'इलामको चियापत्ती र ताजा दूधमा उमालिएको क्लासिक नेपाली दूध चिया।',
      priceRs: 30,
      visualKey: 'milk_tea',
      isFeatured: true,
      supportsTeaOptions: true,
      supportsSugarOptions: true,
    },
    {
      id: 'prod-black-tea',
      categoryId: 'cat-tea',
      name: 'Black Tea',
      nameNe: 'कालो चिया',
      description: 'Clean, aromatic loose-leaf Ilam black tea brewed bright and smooth.',
      descriptionNe: 'इलामको सुगन्धित कालो चिया, हल्का र ताजा स्वादमा।',
      priceRs: 20,
      visualKey: 'black_tea',
      isFeatured: false,
      supportsTeaOptions: true,
      supportsSugarOptions: true,
    },
    {
      id: 'prod-masala-tea',
      categoryId: 'cat-tea',
      name: 'Masala Tea',
      nameNe: 'मसला चिया',
      description: 'House blend of green cardamom, cinnamon, cloves, and crushed ginger.',
      descriptionNe: 'सुकुमेल, दालचिनी, ल्वाङ र अदुवा मिसाइएको सुगन्धित मसला चिया।',
      priceRs: 50,
      visualKey: 'masala_tea',
      isFeatured: true,
      supportsTeaOptions: true,
      supportsSugarOptions: true,
    },
    {
      id: 'prod-lemon-tea',
      categoryId: 'cat-tea',
      name: 'Lemon Tea',
      nameNe: 'कागती चिया',
      description: 'Zesty fresh Nepali lemon infused with light black tea.',
      descriptionNe: 'ताजा कागतीको रस मिसाइएको स्फूर्तिदायक कालो चिया।',
      priceRs: 40,
      visualKey: 'lemon_tea',
      isFeatured: false,
      supportsTeaOptions: false,
      supportsSugarOptions: true,
    },
    {
      id: 'prod-ginger-tea',
      categoryId: 'cat-tea',
      name: 'Ginger Tea',
      nameNe: 'अदुवा चिया',
      description: 'Warming freshly pounded ginger steeped slowly in sweet milk tea.',
      descriptionNe: 'ताजा पिसेको अदुवासहित न्यानो दूध चिया।',
      priceRs: 40,
      visualKey: 'ginger_tea',
      isFeatured: false,
      supportsTeaOptions: true,
      supportsSugarOptions: true,
    },
    {
      id: 'prod-matka-tea',
      categoryId: 'cat-special',
      name: 'Matka Tea',
      nameNe: 'मटका चिया',
      description: 'Slow-reduced smoky masala milk tea poured into a warm clay matka cup.',
      descriptionNe: 'माटोको तातो मटकामा पस्किएको गाढा र सुगन्धित विशेष चिया।',
      priceRs: 80,
      visualKey: 'matka_tea',
      isFeatured: true,
      supportsTeaOptions: true,
      supportsSugarOptions: true,
    },
    {
      id: 'prod-black-coffee',
      categoryId: 'cat-coffee',
      name: 'Black Coffee',
      nameNe: 'कालो कफी',
      description: 'Freshly brewed medium-roast Himalayan Arabica black coffee.',
      descriptionNe: 'नेपाली अराबिका कफीको ताजा कालो कफी।',
      priceRs: 80,
      visualKey: 'black_coffee',
      isFeatured: false,
      supportsTeaOptions: false,
      supportsSugarOptions: true,
    },
    {
      id: 'prod-milk-coffee',
      categoryId: 'cat-coffee',
      name: 'Milk Coffee',
      nameNe: 'दूध कफी',
      description: 'Smooth Nepali Arabica espresso folded with hot velvety milk.',
      descriptionNe: 'तातो र क्रिमी दूधमा बनाइएको नेपाली दूध कफी।',
      priceRs: 100,
      visualKey: 'milk_coffee',
      isFeatured: true,
      supportsTeaOptions: false,
      supportsSugarOptions: true,
    },
    {
      id: 'prod-cold-coffee',
      categoryId: 'cat-cold',
      name: 'Cold Coffee',
      nameNe: 'कोल्ड कफी',
      description: 'Chilled blended milk coffee topped with light froth.',
      descriptionNe: 'बरफ र दूधसँग ब्लेंड गरिएको चिसो कफी।',
      priceRs: 150,
      visualKey: 'cold_coffee',
      isFeatured: false,
      supportsTeaOptions: false,
      supportsSugarOptions: true,
    },
    {
      id: 'prod-mineral-water',
      categoryId: 'cat-cold',
      name: 'Mineral Water',
      nameNe: 'मिनरल वाटर',
      description: 'Sealed 1L chilled purified drinking water bottle.',
      descriptionNe: 'सिल गरिएको १ लिटर सफा पिउने पानी।',
      priceRs: 25,
      visualKey: 'mineral_water',
      isFeatured: false,
      supportsTeaOptions: false,
      supportsSugarOptions: false,
    },
    {
      id: 'prod-samosa-plate',
      categoryId: 'cat-snacks',
      name: 'Samosa Plate',
      nameNe: 'समोसा प्लेट',
      description: 'Two crisp spiced potato samosas served with mint and tomato achar.',
      descriptionNe: 'दुई वटा तात्तातो समोसा र पुदिना-गोलभेडाको अचार।',
      priceRs: 50,
      visualKey: 'samosa_plate',
      isFeatured: true,
      supportsTeaOptions: false,
      supportsSugarOptions: false,
    },
    {
      id: 'prod-cookies',
      categoryId: 'cat-snacks',
      name: 'Cookies',
      nameNe: 'बिस्कुट / कुकिज',
      description: 'House-baked butter tea cookies, crisp and lightly sweet.',
      descriptionNe: 'चियासँग खानका लागि ताजा बेक गरिएको बटर कुकिज।',
      priceRs: 25,
      visualKey: 'cookies',
      isFeatured: false,
      supportsTeaOptions: false,
      supportsSugarOptions: false,
    },
    {
      id: 'prod-bun-maska',
      categoryId: 'cat-snacks',
      name: 'Bun Maska',
      nameNe: 'बन मस्का',
      description: 'Soft toasted sweet bun generously layered with whipped butter.',
      descriptionNe: 'नरम सेकेको बनमा ताजा मक्खन लगाइएको।',
      priceRs: 60,
      visualKey: 'bun_maska',
      isFeatured: false,
      supportsTeaOptions: false,
      supportsSugarOptions: false,
    },
    {
      id: 'prod-sel-roti',
      categoryId: 'cat-breakfast',
      name: 'Sel Roti',
      nameNe: 'सेल रोटी',
      description: 'Golden crispy Nepali ring bread made from lightly sweetened rice batter.',
      descriptionNe: 'चामलको पिठोबाट बनाइएको ताजा र कुरकुरा नेपाली सेल रोटी।',
      priceRs: 30,
      visualKey: 'sel_roti',
      isFeatured: true,
      supportsTeaOptions: false,
      supportsSugarOptions: false,
    },
  ];

  const products: Product[] = rawProducts.map((item, idx) => ({
    id: item.id,
    categoryId: item.categoryId,
    name: item.name,
    nameNe: item.nameNe,
    description: item.description,
    descriptionNe: item.descriptionNe,
    pricePaisa: rupeesToPaisa(item.priceRs),
    imageUrl: PRODUCT_IMAGES[item.visualKey] || null,
    visualKey: item.visualKey,
    isAvailable: true,
    isFeatured: item.isFeatured,
    isArchived: false,
    sortOrder: idx + 1,
    supportsTeaOptions: item.supportsTeaOptions,
    supportsSugarOptions: item.supportsSugarOptions,
    createdAt: now,
    updatedAt: now,
  }));

  const defaultTokens: Record<number, string> = {
    1: 'cg-t01-k9m4p2x7q8',
    2: 'cg-t02-w5n8r3v6b4',
    3: 'cg-t03-h2j7c9z4m6',
    4: 'cg-t04-d6f3s8k5p2',
    5: 'cg-t05-q4x9v2n7t8',
    6: 'cg-t06-b8r5m3j6y4',
    7: 'cg-t07-z3c7w9f2h5',
  };

  const tables: RestaurantTable[] = [1, 2, 3, 4, 5, 6, 7].map((num) => {
    const code = String(num).padStart(2, '0');
    return {
      id: `table-${code}`,
      code,
      name: `Table ${code}`,
      nameNe: `टेबल ${toNepaliDigits(code)}`,
      seats: num <= 4 ? 4 : num <= 6 ? 2 : 6,
      lifecycleStatus: 'active',
      qrToken: defaultTokens[num],
      qrTokenVersion: 1,
      activeSessionId: null,
      createdAt: now,
      updatedAt: now,
    };
  });

  const staffProfiles: Profile[] = [
    {
      id: 'staff-admin-1',
      username: 'admin',
      displayName: 'Bikash Shrestha',
      role: 'admin',
      isActive: true,
      isDemoSample: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'staff-waiter-1',
      username: 'waiter',
      displayName: 'Sita Gurung',
      role: 'waiter',
      isActive: true,
      isDemoSample: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    version: 1,
    counters: {
      order: 0,
      request: 0,
      bill: 0,
      receipt: 0,
      credit: 0,
      visit: 0,
      guestRef: 100,
    },
    shop,
    categories,
    products,
    tables,
    sessions: [],
    guestSessions: [],
    orders: [],
    waiterRequests: [],
    bills: [],
    payments: [],
    credits: [],
    notifications: [],
    activityLogs: [
      {
        id: 'log-init',
        actorId: 'system',
        actorName: 'System',
        actorRole: 'system',
        action: 'bootstrap',
        entityType: 'shop',
        entityId: 'chiya-godam',
        summary: 'Initialized Chiya Godam with Tables 01–07 and 14 menu items.',
        createdAt: now,
      },
    ],
    staffProfiles,
    idempotencyRecords: {},
  };
}
