import { writeFileSync } from "node:fs";
import path from "node:path";

function fnv1a(value) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function slugify(text) {
  return text.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

const COLORS = [
  "Navy", "Olive", "White", "Black", "Sky Blue", "Burgundy", "Charcoal", "Sand",
  "Forest Green", "Rust", "Mustard", "Lilac", "Blush Pink", "Teal", "Cream", "Coral",
];

const CATEGORIES = [
  { slug: "fashion", name: "Fashion", parent: null, description: "Apparel, footwear and accessories for the whole family." },
  { slug: "men", name: "Men", parent: "fashion", description: "Men's tops, bottoms, outerwear, footwear and accessories." },
  { slug: "women", name: "Women", parent: "fashion", description: "Women's tops, bottoms, dresses, outerwear, footwear and accessories." },
  { slug: "boys", name: "Boys", parent: "fashion", description: "Boys' clothing, outerwear, footwear and accessories." },
  { slug: "girls", name: "Girls", parent: "fashion", description: "Girls' clothing, dresses, outerwear, footwear and accessories." },
];

const BRANCHES = {
  men: {
    label: "Men",
    audience: "men",
    sizes: ["S", "M", "L", "XL", "XXL"],
    ageText: "Made for men.",
    tags: ["men", "mens", "adult"],
  },
  women: {
    label: "Women",
    audience: "women",
    sizes: ["XS", "S", "M", "L", "XL"],
    ageText: "Made for women.",
    tags: ["women", "womens", "adult"],
  },
  boys: {
    label: "Boys",
    audience: "boys",
    sizes: ["4-5Y", "6-7Y", "8-9Y", "10-11Y", "12-13Y"],
    ageText: "Designed for boys aged 4 to 13 years, including 10-year-olds.",
    tags: ["boys", "kids", "children"],
  },
  girls: {
    label: "Girls",
    audience: "girls",
    sizes: ["4-5Y", "6-7Y", "8-9Y", "10-11Y", "12-13Y"],
    ageText: "Designed for girls aged 4 to 13 years, including 10-year-olds.",
    tags: ["girls", "kids", "children"],
  },
};

const SHOE_SIZES = {
  men: ["UK 6", "UK 7", "UK 8", "UK 9", "UK 10"],
  women: ["UK 4", "UK 5", "UK 6", "UK 7", "UK 8"],
  boys: ["UK 1", "UK 2", "UK 3", "UK 4", "UK 5"],
  girls: ["UK 1", "UK 2", "UK 3", "UK 4", "UK 5"],
};

const BRANDS = [
  "Northloom", "Aarav & Co.", "Mira Studio", "Little Loom", "Tiny Threads",
  "Stride Works", "RidgeLine", "Bloom & Co.", "Urban Dhaga", "Peak House",
  "Cedar & Coast", "Nimbus Wear",
];

const LEAVES = [
  // Men
  {
    branch: "men", slug: "men-tops", name: "Tops", count: 10, priceBand: [699, 1699],
    templates: [
      { type: "t-shirt", noun: "T-Shirt", fabric: "Cotton", fit: "Regular", occasion: "Everyday casual wear", extra: "Soft breathable jersey with a clean ribbed neckline.", attrs: { Neck: "Crew Neck", Sleeve: "Short Sleeve" } },
      { type: "shirt", noun: "Shirt", fabric: "Oxford Cotton", fit: "Slim", occasion: "Office and smart-casual days", extra: "Button-down collar with a curved hem and chest pocket.", attrs: { Collar: "Button-Down", Sleeve: "Long Sleeve" } },
      { type: "polo", noun: "Polo T-Shirt", fabric: "Pique Cotton", fit: "Regular", occasion: "Weekend outings and smart-casual Fridays", extra: "Ribbed collar and two-button placket.", attrs: { Neck: "Polo Collar", Sleeve: "Short Sleeve" } },
    ],
  },
  {
    branch: "men", slug: "men-bottoms", name: "Bottoms", count: 8, priceBand: [1199, 2799],
    templates: [
      { type: "jeans", noun: "Jeans", fabric: "Stretch Denim", fit: "Straight", occasion: "All-day casual wear", extra: "Five-pocket styling with a mid-rise waist.", attrs: { Rise: "Mid Rise", Closure: "Button and Zip" } },
      { type: "chinos", noun: "Chinos", fabric: "Cotton Twill", fit: "Slim Tapered", occasion: "Office and weekend wear", extra: "Wrinkle-resistant twill with slant pockets.", attrs: { Rise: "Mid Rise", Closure: "Button and Zip" } },
      { type: "trousers", noun: "Trousers", fabric: "Poly-Viscose Blend", fit: "Regular", occasion: "Formal and business settings", extra: "Pressed crease front with a hidden hook closure.", attrs: { Rise: "Mid Rise", Closure: "Hook and Zip" } },
      { type: "shorts", noun: "Shorts", fabric: "Cotton", fit: "Regular", occasion: "Summer and holiday wear", extra: "Above-knee length with an elasticated drawcord waist.", attrs: { Length: "Above Knee", Waist: "Elastic Drawcord" } },
    ],
  },
  {
    branch: "men", slug: "men-outerwear", name: "Outerwear", count: 8, priceBand: [1799, 4499],
    templates: [
      { type: "jacket", noun: "Jacket", fabric: "Polyester Shell", fit: "Regular", occasion: "Cold-weather layering", extra: "Warm fleece-lined body, stand collar and zip pockets for winter days.", attrs: { Warmth: "Warm", Lining: "Fleece", Closure: "Full Zip" } },
      { type: "hoodie", noun: "Hoodie", fabric: "Cotton Fleece", fit: "Relaxed", occasion: "Lounge and travel", extra: "Kangaroo pocket, double-lined hood and ribbed cuffs.", attrs: { Neck: "Hooded", Sleeve: "Long Sleeve" } },
      { type: "sweatshirt", noun: "Sweatshirt", fabric: "Brushed Fleece", fit: "Regular", occasion: "Cool evenings", extra: "Soft brushed interior with ribbed hem.", attrs: { Neck: "Crew Neck", Sleeve: "Long Sleeve" } },
      { type: "sweater", noun: "Sweater", fabric: "Acrylic Wool", fit: "Regular", occasion: "Winter office and casual wear", extra: "Warm rib-knit crew neck with a comfortable stretch.", attrs: { Warmth: "Warm", Knit: "Rib Knit" } },
    ],
  },
  {
    branch: "men", slug: "men-footwear", name: "Footwear", count: 8, priceBand: [1299, 3999],
    templates: [
      { type: "sneakers", noun: "Sneakers", fabric: "Mesh and Synthetic", fit: "True to size", occasion: "Daily wear and light training", extra: "Cushioned insole with a grippy rubber outsole.", attrs: { Sole: "Rubber", Closure: "Lace-Up" } },
      { type: "loafers", noun: "Loafers", fabric: "Faux Leather", fit: "True to size", occasion: "Formal and smart-casual outfits", extra: "Slip-on design with a padded footbed.", attrs: { Sole: "TPR", Closure: "Slip-On" } },
      { type: "boots", noun: "Boots", fabric: "Suede and Synthetic", fit: "True to size", occasion: "Outdoor and winter wear", extra: "Ankle-high upper with a lugged outsole.", attrs: { Sole: "Rubber", Closure: "Lace-Up" } },
      { type: "sandals", noun: "Sandals", fabric: "Synthetic", fit: "True to size", occasion: "Casual summer days", extra: "Adjustable straps with a contoured footbed.", attrs: { Sole: "EVA", Closure: "Velcro" } },
    ],
  },
  {
    branch: "men", slug: "men-accessories", name: "Accessories", count: 6, priceBand: [499, 2499],
    templates: [
      { type: "watch", noun: "Watch", fabric: "Stainless Steel", fit: "One size", occasion: "Everyday and formal wear", extra: "Minimal analog dial with a scratch-resistant mineral glass.", attrs: { Display: "Analog", Strap: "Metal Link" } },
      { type: "belt", noun: "Belt", fabric: "Genuine Leather", fit: "Adjustable", occasion: "Formal and casual trousers", extra: "Pin buckle with a reversible strap.", attrs: { Buckle: "Pin Buckle", Width: "35 mm" } },
      { type: "wallet", noun: "Wallet", fabric: "Leather", fit: "Compact", occasion: "Daily carry", extra: "Bi-fold design with six card slots and a coin pocket.", attrs: { Compartments: "6 Card Slots", Closure: "Bi-Fold" } },
      { type: "cap", noun: "Cap", fabric: "Cotton Twill", fit: "Adjustable", occasion: "Outdoor and sports wear", extra: "Curved brim with an adjustable back strap.", attrs: { Style: "Baseball Cap", Closure: "Strapback" } },
      { type: "sunglasses", noun: "Sunglasses", fabric: "Acetate and Polycarbonate", fit: "Medium", occasion: "Sunny days and travel", extra: "UV400 polarized lenses in a classic square frame.", attrs: { Lens: "UV400 Polarized", Frame: "Square" } },
    ],
  },
  // Women
  {
    branch: "women", slug: "women-tops", name: "Tops", count: 8, priceBand: [599, 1799],
    templates: [
      { type: "t-shirt", noun: "T-Shirt", fabric: "Cotton", fit: "Relaxed", occasion: "Everyday casual wear", extra: "Soft combed cotton with a drop-shoulder sleeve.", attrs: { Neck: "Round Neck", Sleeve: "Short Sleeve" } },
      { type: "top", noun: "Top", fabric: "Rayon", fit: "Regular", occasion: "Casual outings and brunch", extra: "Flowy drape with a pleated front.", attrs: { Neck: "Square Neck", Sleeve: "Sleeveless" } },
      { type: "blouse", noun: "Blouse", fabric: "Georgette", fit: "Regular", occasion: "Work and festive evenings", extra: "Lightweight fabric with a tie-up waist detail.", attrs: { Neck: "V Neck", Sleeve: "Three-Quarter Sleeve" } },
      { type: "shirt", noun: "Shirt", fabric: "Linen Blend", fit: "Relaxed", occasion: "Vacation and smart-casual wear", extra: "Relaxed collar with roll-up sleeves.", attrs: { Collar: "Spread Collar", Sleeve: "Long Sleeve" } },
    ],
  },
  {
    branch: "women", slug: "women-bottoms", name: "Bottoms", count: 6, priceBand: [999, 2499],
    templates: [
      { type: "jeans", noun: "Jeans", fabric: "Stretch Denim", fit: "High-Rise Skinny", occasion: "Everyday casual wear", extra: "High-rise waist with a four-way stretch.", attrs: { Rise: "High Rise", Closure: "Button and Zip" } },
      { type: "trousers", noun: "Trousers", fabric: "Crepe", fit: "Wide Leg", occasion: "Office and smart-casual days", extra: "Flowy wide leg with an elasticated back waist.", attrs: { Rise: "High Rise", Waist: "Partially Elastic" } },
      { type: "skirt", noun: "Skirt", fabric: "Cotton Blend", fit: "A-Line", occasion: "Casual and semi-formal outings", extra: "Flared A-line silhouette with a concealed zip.", attrs: { Length: "Midi", Waist: "High Waist" } },
      { type: "leggings", noun: "Leggings", fabric: "Cotton Spandex", fit: "Slim", occasion: "Everyday layering and yoga", extra: "Four-way stretch with a wide waistband.", attrs: { Waist: "High Waist", Length: "Ankle" } },
      { type: "shorts", noun: "Shorts", fabric: "Denim", fit: "High-Rise", occasion: "Summer days", extra: "Frayed hem with a button closure.", attrs: { Length: "Mid Thigh", Waist: "High Waist" } },
    ],
  },
  {
    branch: "women", slug: "women-dresses", name: "Dresses", count: 8, priceBand: [1299, 3999],
    templates: [
      { type: "dress", noun: "Dress", fabric: "Viscose", fit: "Fit-and-Flare", occasion: "Brunch, parties and festive days", extra: "Flattering fit-and-flare silhouette with a concealed back zip.", attrs: { Length: "Midi", Neck: "Round Neck", Sleeve: "Short Sleeve" } },
      { type: "dress", noun: "Maxi Dress", fabric: "Georgette", fit: "Flared", occasion: "Beach holidays and evening events", extra: "Floor-length flowy maxi with a tie belt.", attrs: { Length: "Maxi", Neck: "V Neck", Sleeve: "Sleeveless" } },
      { type: "dress", noun: "Wrap Dress", fabric: "Crepe", fit: "Wrap", occasion: "Work and dinner dates", extra: "Wrap front with a self-tie waist and flutter sleeves.", attrs: { Length: "Knee Length", Neck: "V Neck", Sleeve: "Short Sleeve" } },
      { type: "dress", noun: "Shirt Dress", fabric: "Cotton", fit: "Relaxed", occasion: "Day trips and casual Fridays", extra: "Button-down shirt dress with a removable belt.", attrs: { Length: "Midi", Neck: "Collar", Sleeve: "Half Sleeve" } },
    ],
  },
  {
    branch: "women", slug: "women-outerwear", name: "Outerwear", count: 6, priceBand: [1499, 3999],
    templates: [
      { type: "jacket", noun: "Jacket", fabric: "Polyester", fit: "Regular", occasion: "Cool evenings and travel", extra: "Warm zip-front jacket with a soft fleece lining.", attrs: { Warmth: "Warm", Closure: "Full Zip" } },
      { type: "cardigan", noun: "Cardigan", fabric: "Acrylic Knit", fit: "Relaxed", occasion: "Office layering", extra: "Open-front knit with ribbed cuffs and hem.", attrs: { Length: "Longline", Sleeve: "Long Sleeve" } },
      { type: "coat", noun: "Coat", fabric: "Wool Blend", fit: "Regular", occasion: "Winter workwear", extra: "Notched lapel with a double-breasted front.", attrs: { Warmth: "Warm", Closure: "Button" } },
      { type: "sweater", noun: "Sweater", fabric: "Acrylic Wool", fit: "Regular", occasion: "Winter casual wear", extra: "Soft crew-neck knit with a ribbed finish.", attrs: { Warmth: "Warm", Knit: "Cable Knit" } },
    ],
  },
  {
    branch: "women", slug: "women-footwear", name: "Footwear", count: 6, priceBand: [999, 3499],
    templates: [
      { type: "heels", noun: "Heels", fabric: "Synthetic Patent", fit: "True to size", occasion: "Parties and formal events", extra: "Comfortable block heel with an ankle strap.", attrs: { Heel: "Block Heel 3 inch", Closure: "Buckle" } },
      { type: "flats", noun: "Flats", fabric: "Faux Leather", fit: "True to size", occasion: "Everyday and office wear", extra: "Cushioned insole with a rounded toe.", attrs: { Sole: "TPR", Closure: "Slip-On" } },
      { type: "sneakers", noun: "Sneakers", fabric: "Mesh", fit: "True to size", occasion: "Casual and walking days", extra: "Lightweight knit upper with a memory-foam insole.", attrs: { Sole: "Rubber", Closure: "Lace-Up" } },
      { type: "sandals", noun: "Sandals", fabric: "Synthetic", fit: "True to size", occasion: "Summer and ethnic wear", extra: "Cushioned flat sole with adjustable straps.", attrs: { Sole: "EVA", Closure: "Buckle" } },
    ],
  },
  {
    branch: "women", slug: "women-accessories", name: "Accessories", count: 6, priceBand: [499, 2999],
    templates: [
      { type: "handbag", noun: "Handbag", fabric: "Vegan Leather", fit: "Medium", occasion: "Work and social outings", extra: "Structured tote with a detachable shoulder strap.", attrs: { Compartments: "3", Closure: "Zip" } },
      { type: "earrings", noun: "Earrings", fabric: "Brass and Gold Tone", fit: "One size", occasion: "Festive and evening wear", extra: "Lightweight jhumka style with secure push backs.", attrs: { Style: "Jhumka", Finish: "Gold Tone" } },
      { type: "scarf", noun: "Scarf", fabric: "Silk Blend", fit: "Free size", occasion: "Travel and layering", extra: "Printed lightweight scarf with hand-rolled edges.", attrs: { Length: "180 cm", Finish: "Printed" } },
      { type: "sunglasses", noun: "Sunglasses", fabric: "Acetate", fit: "Medium", occasion: "Sunny days and holidays", extra: "Oversized UV400 lenses with a glossy frame.", attrs: { Lens: "UV400", Frame: "Oversized" } },
      { type: "watch", noun: "Watch", fabric: "Stainless Steel", fit: "One size", occasion: "Work and everyday wear", extra: "Slim mesh strap with a minimalist dial.", attrs: { Display: "Analog", Strap: "Mesh" } },
    ],
  },
  // Boys
  {
    branch: "boys", slug: "boys-tops", name: "Tops", count: 9, priceBand: [399, 1099],
    templates: [
      { type: "t-shirt", noun: "T-Shirt", fabric: "Cotton Jersey", fit: "Regular", occasion: "School, play and everyday wear", extra: "Soft skin-friendly cotton with a tear-resistant neckline.", attrs: { Neck: "Crew Neck", Sleeve: "Short Sleeve" } },
      { type: "shirt", noun: "Shirt", fabric: "Cotton Poplin", fit: "Regular", occasion: "School events and family functions", extra: "Easy iron button-down with a chest pocket.", attrs: { Collar: "Spread Collar", Sleeve: "Long Sleeve" } },
      { type: "polo", noun: "Polo T-Shirt", fabric: "Pique Cotton", fit: "Regular", occasion: "Casual outings and sports days", extra: "Classic tipped collar with a two-button placket.", attrs: { Neck: "Polo Collar", Sleeve: "Short Sleeve" } },
    ],
  },
  {
    branch: "boys", slug: "boys-bottoms", name: "Bottoms", count: 8, priceBand: [599, 1599],
    templates: [
      { type: "jeans", noun: "Jeans", fabric: "Stretch Denim", fit: "Regular", occasion: "Everyday and school casual wear", extra: "Adjustable inner waistband and reinforced knees.", attrs: { Rise: "Mid Rise", Closure: "Button and Zip" } },
      { type: "shorts", noun: "Shorts", fabric: "Cotton Twill", fit: "Regular", occasion: "Summer play and holidays", extra: "Elastic waist with a drawcord and side pockets.", attrs: { Waist: "Elastic Drawcord", Length: "Knee Length" } },
      { type: "trousers", noun: "Trousers", fabric: "Cotton Blend", fit: "Regular", occasion: "School and formal occasions", extra: "Adjustable waist tabs with a permanent crease.", attrs: { Rise: "Mid Rise", Closure: "Hook and Zip" } },
      { type: "joggers", noun: "Joggers", fabric: "Cotton Fleece", fit: "Regular", occasion: "Playtime and travel", extra: "Cuffed ankles with a soft brushed interior.", attrs: { Waist: "Elastic Drawcord", Fit: "Cuffed" } },
    ],
  },
  {
    branch: "boys", slug: "boys-outerwear", name: "Outerwear", count: 8, priceBand: [1199, 2999],
    templates: [
      { type: "jacket", noun: "Jacket", fabric: "Polyester Shell", fit: "Regular", occasion: "Cold-weather layering", extra: "Warm fleece-lined winter jacket for boys, with a water-resistant shell and zip pockets.", attrs: { Warmth: "Warm", Lining: "Fleece", Closure: "Full Zip", Season: "Winter" }, highlight: true },
      { type: "hoodie", noun: "Hoodie", fabric: "Cotton Fleece", fit: "Regular", occasion: "School and weekend wear", extra: "Kangaroo pocket with a soft brushed interior.", attrs: { Neck: "Hooded", Sleeve: "Long Sleeve" } },
      { type: "sweatshirt", noun: "Sweatshirt", fabric: "Fleece", fit: "Regular", occasion: "Cool evenings and travel", extra: "Ribbed cuffs and hem with a crew neckline.", attrs: { Neck: "Crew Neck", Sleeve: "Long Sleeve" } },
      { type: "sweater", noun: "Sweater", fabric: "Acrylic Wool", fit: "Regular", occasion: "Winter school and family events", extra: "Warm pullover knit with a easy-on crew neck.", attrs: { Warmth: "Warm", Knit: "Rib Knit" } },
    ],
  },
  {
    branch: "boys", slug: "boys-footwear", name: "Footwear", count: 8, priceBand: [799, 2299],
    templates: [
      { type: "sneakers", noun: "Sneakers", fabric: "Mesh and Synthetic", fit: "True to size", occasion: "School and play", extra: "Lightweight cushioned sole with a secure velcro strap.", attrs: { Sole: "EVA", Closure: "Velcro" } },
      { type: "sandals", noun: "Sandals", fabric: "Synthetic", fit: "True to size", occasion: "Summer and everyday wear", extra: "Quick-dry straps with an anti-slip footbed.", attrs: { Sole: "EVA", Closure: "Velcro" } },
      { type: "school shoes", noun: "School Shoes", fabric: "Faux Leather", fit: "True to size", occasion: "School uniforms", extra: "Durable lace-up with a scuff-resistant toe.", attrs: { Sole: "TPR", Closure: "Lace-Up" } },
      { type: "boots", noun: "Boots", fabric: "Synthetic", fit: "True to size", occasion: "Outdoor and winter trips", extra: "Ankle support with a grippy outsole.", attrs: { Sole: "Rubber", Closure: "Lace-Up" } },
    ],
  },
  {
    branch: "boys", slug: "boys-accessories", name: "Accessories", count: 7, priceBand: [299, 1499],
    templates: [
      { type: "cap", noun: "Cap", fabric: "Cotton", fit: "Adjustable", occasion: "Sports and outdoor play", extra: "Curved brim with an adjustable strap and breathable eyelets.", attrs: { Style: "Baseball Cap", Closure: "Strapback" } },
      { type: "backpack", noun: "Backpack", fabric: "Polyester", fit: "Medium", occasion: "School and day trips", extra: "Padded laptop sleeve and reflective strips for safety.", attrs: { Capacity: "18 L", Compartments: "3" } },
      { type: "watch", noun: "Watch", fabric: "Silicone and Resin", fit: "One size", occasion: "Everyday and school wear", extra: "Easy-read digital display with a soft strap.", attrs: { Display: "Digital", Strap: "Silicone" } },
      { type: "sunglasses", noun: "Sunglasses", fabric: "Polycarbonate", fit: "Medium", occasion: "Holidays and outdoor days", extra: "Flexible frames with UV400 lenses.", attrs: { Lens: "UV400", Frame: "Sporty" } },
    ],
  },
  // Girls
  {
    branch: "girls", slug: "girls-tops", name: "Tops", count: 7, priceBand: [399, 1199],
    templates: [
      { type: "top", noun: "Top", fabric: "Cotton Lycra", fit: "Regular", occasion: "Everyday and school casual wear", extra: "Soft stretch top with a playful gathered hem.", attrs: { Neck: "Round Neck", Sleeve: "Short Sleeve" } },
      { type: "t-shirt", noun: "T-Shirt", fabric: "Cotton", fit: "Relaxed", occasion: "Play and casual outings", extra: "Breathable cotton with a printed front and easy neckline.", attrs: { Neck: "Crew Neck", Sleeve: "Short Sleeve" } },
      { type: "blouse", noun: "Blouse", fabric: "Georgette", fit: "Regular", occasion: "Parties and family functions", extra: "Tie-up waist with a soft lined bodice.", attrs: { Neck: "Boat Neck", Sleeve: "Half Sleeve" } },
    ],
  },
  {
    branch: "girls", slug: "girls-bottoms", name: "Bottoms", count: 6, priceBand: [599, 1599],
    templates: [
      { type: "jeans", noun: "Jeans", fabric: "Stretch Denim", fit: "Skinny", occasion: "Everyday and casual outings", extra: "Adjustable inner waistband with a soft stretch.", attrs: { Rise: "Mid Rise", Closure: "Button and Zip" } },
      { type: "skirt", noun: "Skirt", fabric: "Cotton Blend", fit: "A-Line", occasion: "School and parties", extra: "Flared skirt with an elasticated waistband.", attrs: { Length: "Knee Length", Waist: "Elastic" } },
      { type: "shorts", noun: "Shorts", fabric: "Cotton", fit: "Regular", occasion: "Summer and playtime", extra: "Soft elastic waist with ruffled hems.", attrs: { Waist: "Elastic", Length: "Mid Thigh" } },
      { type: "leggings", noun: "Leggings", fabric: "Cotton Spandex", fit: "Slim", occasion: "Everyday layering", extra: "Soft stretch fabric with a comfort waistband.", attrs: { Waist: "Elastic", Length: "Ankle" } },
    ],
  },
  {
    branch: "girls", slug: "girls-dresses", name: "Dresses", count: 10, priceBand: [899, 2999],
    templates: [
      { type: "dress", noun: "Dress", fabric: "Cotton", fit: "Fit-and-Flare", occasion: "Birthdays, parties and family functions", extra: "Twirl-worthy fit-and-flare dress with a concealed back zip.", attrs: { Length: "Knee Length", Neck: "Round Neck", Sleeve: "Short Sleeve" } },
      { type: "dress", noun: "Party Dress", fabric: "Tulle and Satin", fit: "Ball Gown", occasion: "Birthdays and festive parties", extra: "Layered tulle skirt with a satin bow at the waist.", attrs: { Length: "Tea Length", Neck: "Strappy", Sleeve: "Sleeveless" } },
      { type: "dress", noun: "Maxi Dress", fabric: "Rayon", fit: "Flared", occasion: "Holidays and summer outings", extra: "Flowy floor-length dress with a smocked bodice.", attrs: { Length: "Maxi", Neck: "Square Neck", Sleeve: "Short Sleeve" } },
      { type: "dress", noun: "Shirt Dress", fabric: "Cotton", fit: "A-Line", occasion: "School events and casual days", extra: "Button-front shirt dress with a fabric belt.", attrs: { Length: "Midi", Neck: "Collar", Sleeve: "Half Sleeve" } },
      { type: "dress", noun: "A-Line Dress", fabric: "Crepe", fit: "A-Line", occasion: "Weddings and festivals", extra: "Flared A-line dress with delicate embroidered trim.", attrs: { Length: "Knee Length", Neck: "V Neck", Sleeve: "Cap Sleeve" } },
    ],
  },
  {
    branch: "girls", slug: "girls-outerwear", name: "Outerwear", count: 6, priceBand: [999, 2499],
    templates: [
      { type: "jacket", noun: "Jacket", fabric: "Polyester", fit: "Regular", occasion: "Cold-weather layering", extra: "Warm fleece-lined jacket with a water-resistant shell and hood.", attrs: { Warmth: "Warm", Lining: "Fleece", Closure: "Full Zip", Season: "Winter" }, highlight: true },
      { type: "cardigan", noun: "Cardigan", fabric: "Acrylic Knit", fit: "Regular", occasion: "School and cool evenings", extra: "Soft open-front knit with ribbed trim.", attrs: { Length: "Waist Length", Sleeve: "Long Sleeve" } },
      { type: "sweater", noun: "Sweater", fabric: "Acrylic Wool", fit: "Regular", occasion: "Winter school and outings", extra: "Warm knit pullover with a ribbed crew neck.", attrs: { Warmth: "Warm", Knit: "Rib Knit" } },
      { type: "coat", noun: "Coat", fabric: "Wool Blend", fit: "A-Line", occasion: "Winter parties and travel", extra: "Double-breasted coat with front pockets.", attrs: { Warmth: "Warm", Closure: "Button" } },
    ],
  },
  {
    branch: "girls", slug: "girls-footwear", name: "Footwear", count: 6, priceBand: [699, 2099],
    templates: [
      { type: "sandals", noun: "Sandals", fabric: "Synthetic", fit: "True to size", occasion: "Summer and ethnic wear", extra: "Adjustable buckles with a cushioned footbed.", attrs: { Sole: "EVA", Closure: "Buckle" } },
      { type: "flats", noun: "Flats", fabric: "Faux Leather", fit: "True to size", occasion: "School and everyday wear", extra: "Mary Jane style with a secure strap.", attrs: { Sole: "TPR", Closure: "Velcro" } },
      { type: "sneakers", noun: "Sneakers", fabric: "Mesh", fit: "True to size", occasion: "Playtime and school sports", extra: "Lightweight sole with easy velcro straps.", attrs: { Sole: "EVA", Closure: "Velcro" } },
      { type: "boots", noun: "Boots", fabric: "Synthetic", fit: "True to size", occasion: "Winter and outdoor trips", extra: "Warm lined ankle boots with a grippy sole.", attrs: { Sole: "Rubber", Closure: "Zip" } },
    ],
  },
  {
    branch: "girls", slug: "girls-accessories", name: "Accessories", count: 5, priceBand: [249, 1299],
    templates: [
      { type: "headband", noun: "Headband", fabric: "Satin and Plastic", fit: "One size", occasion: "Parties and everyday styling", extra: "Bow detail with a soft no-pinch band.", attrs: { Style: "Bow", Finish: "Satin" } },
      { type: "hair clips", noun: "Hair Clips", fabric: "Acrylic", fit: "One size", occasion: "School and festive styling", extra: "Set of six colourful snap clips.", attrs: { Pack: "Set of 6", Finish: "Glossy" } },
      { type: "handbag", noun: "Handbag", fabric: "Vegan Leather", fit: "Small", occasion: "Parties and outings", extra: "Mini satchel with a magnetic flap and shoulder strap.", attrs: { Compartments: "2", Closure: "Magnetic Flap" } },
      { type: "watch", noun: "Watch", fabric: "Silicone and Resin", fit: "One size", occasion: "Everyday and school wear", extra: "Colourful easy-read dial with a soft strap.", attrs: { Display: "Analog", Strap: "Silicone" } },
    ],
  },
];

const STYLE_VARIANTS = [
  "Classic", "Essential", "Signature", "Heritage", "Studio", "Everyday", "Premium",
  "Urban", "Vintage", "Minimal", "Bold", "Relaxed", "Tailored", "Weekend", "Seasonal",
];
const IMAGE_POOL = [
  "1441986300917-64674bd600d8", "1445205170230-053b83016050", "1483985988355-763728e1935b",
  "1523381210434-271e8be1f52b", "1490481651871-ab68de25d43d", "1487222477894-8943e31ef7b2",
  "1496747611176-843222e1e57c", "1509631179647-0177331693ae", "1515886657613-9f3515b0c78f",
  "1529139574466-a303027c1d8b", "1539109136881-3be0616acf4b", "1542272604-787c3835535d",
  "1549298916-b41d501d3772", "1552346154-21d32810aba3", "1556905055-8f358a7a47b2",
  "1576566588028-4147f3842f27", "1591047139829-d91aecb6caea", "1594633312681-425c7b97ccd1",
  "1595777457583-95e059d581b8", "1434389677669-e08b4cac3105", "1442512595331-e89e73853f31",
  "1475178626620-a4d074967452", "1489987707025-afc232f7ea0f", "1495385794356-15371f348c31",
];
const imageUrl = (offset) =>
  `https://images.unsplash.com/photo-${IMAGE_POOL[offset % IMAGE_POOL.length]}?auto=format&fit=crop&w=900&q=80`;

const products = [];
let serial = 0;
for (const leaf of LEAVES) {
  const [minPrice, maxPrice] = leaf.priceBand;
  const branch = BRANCHES[leaf.branch];
  for (let index = 0; index < leaf.count * STYLE_VARIANTS.length; index += 1) {
    const template = leaf.templates[index % leaf.templates.length];
    const color = COLORS[(index + serial + fnv1a(leaf.slug)) % COLORS.length];
    const brand = BRANDS[(serial * 5 + index * 3) % BRANDS.length];
    const seed = fnv1a(`${leaf.slug}:${index}:${template.type}`);
    const random = rng(seed);
    const years = leaf.branch === "boys" || leaf.branch === "girls";
    const namePrefix = years
      ? template.highlight
        ? `${branch.label} Warm Fleece-Lined Winter ${template.noun}`
        : `${branch.label} ${color} ${template.noun}`
      : `${branch.label} ${color} ${template.noun}`;
    const style = STYLE_VARIANTS[Math.floor(index / leaf.count) % STYLE_VARIANTS.length];
    const baseName = template.highlight
      ? index === 0
        ? `${branch.label} Warm Fleece-Lined Winter ${template.noun}`
        : `${branch.label} ${color} Warm Fleece-Lined Winter ${template.noun}`
      : namePrefix;
    const name = index < leaf.count ? baseName : `${branch.label} ${style} ${baseName.slice(branch.label.length + 1)}`;
    const baseSlug = slugify(name);
    const slug = `${baseSlug}-${serial + 1}`;
    const id = `sgf${String(serial + 1).padStart(4, "0")}`;
    const priceRupees = Math.max(minPrice, Math.round((minPrice + random() * (maxPrice - minPrice)) / 10) * 10 - 1);
    const priceMinor = priceRupees * 100;
    const discount = random() < 0.42 ? [10, 15, 20, 25, 30][Math.floor(random() * 5)] : 0;
    const compareAtRupees = discount
      ? Math.ceil(priceRupees / (1 - discount / 100) / 10) * 10 - 1
      : null;
    const compareAtPriceMinor = compareAtRupees && compareAtRupees > priceRupees ? compareAtRupees * 100 : null;
    const rating = Math.min(4.9, Math.max(3.7, Math.round((3.9 + random() * 1.0) * 10) / 10));
    const reviewCount = 12 + Math.floor(random() * 680);
    const tags = new Set([leaf.branch, template.type.replace(/\s+/g, "-")]);
    if (discount >= 20) tags.add("deal");
    if (rating >= 4.5 && reviewCount >= 120) tags.add("bestseller");
    if (index < 2) tags.add("new");
    if (index % 4 === 1) tags.add("featured");
    const footwear = leaf.slug.endsWith("-footwear");
    const accessories = leaf.slug.endsWith("-accessories");
    const sizes = footwear ? SHOE_SIZES[leaf.branch] : accessories ? ["One Size"] : branch.sizes;
    const description = [
      `${name} by ${brand} is a ${template.fit.toLowerCase()} ${template.type} in ${color.toLowerCase()}.`,
      `Made from ${template.fabric.toLowerCase()} for ${template.occasion.toLowerCase()}.`,
      template.extra,
      branch.ageText,
      "Care: machine wash cold with similar colours; do not bleach; tumble dry low.",
    ].join(" ");
    const attributes = {
      Gender: branch.label,
      Category: leaf.name,
      Type: template.type,
      Colour: color,
      Fit: template.fit,
      Fabric: template.fabric,
      Brand: brand,
      Sizes: sizes.join(", "),
      ...template.attrs,
    };
    const variants = sizes.map((size, variantIndex) => {
      const variantRandom = rng(fnv1a(`${id}:${size}:stock`));
      const baseStock = 4 + Math.floor(variantRandom() * 18);
      const stock = index === 0 && variantIndex === sizes.length ? 0 : baseStock;
      return {
        size,
        sku: `SG-${id.toUpperCase()}-${size.replace(/[^A-Z0-9]/g, "")}`,
        stock,
        priceMinor,
        compareAtPriceMinor,
      };
    });
    const totalStock = variants.reduce((sum, variant) => sum + variant.stock, 0);
    products.push({
      id,
      name,
      slug,
      brand,
      categorySlug: leaf.slug,
      categoryPath: `fashion/${leaf.branch}/${slugify(leaf.name)}`,
      priceMinor,
      compareAtPriceMinor,
      currency: "INR",
      images: [imageUrl(serial + fnv1a(leaf.slug)), imageUrl(serial + fnv1a(leaf.slug) + 7)],
      description,
      stock: totalStock,
      rating: rating.toFixed(1),
      reviewCount,
      tags: [...tags],
      attributes,
      variants,
    });
    serial += 1;
  }
}

// Build the category tree entries from the leaves.
for (const leaf of LEAVES) {
  CATEGORIES.push({
    slug: leaf.slug,
    name: leaf.name,
    parent: leaf.branch,
    description: `${BRANCHES[leaf.branch].label} ${leaf.name.toLowerCase()} at ShopGrade.`,
  });
}

const branches = ["men", "women", "boys", "girls"];
const document = {
  schemaVersion: 2,
  generatedAt: "2026-12-31T00:00:00.000Z",
  title: "ShopGrade Fashion Catalog",
  description:
    "Curated 2,400-product fashion catalog covering Men, Women, Boys and Girls across tops, bottoms, dresses, outerwear, footwear and accessories. Products are split per branch into men.json, women.json, boys.json and girls.json in this directory.",
  categories: CATEGORIES,
  branches,
  products: [],
};

const dir = path.join(process.cwd(), "data/catalog");
writeFileSync(path.join(dir, "fashion-catalog.json"), `${JSON.stringify(document, null, 2)}\n`);
for (const branch of branches) {
  const branchProducts = products.filter((product) => product.categoryPath.startsWith(`fashion/${branch}/`));
  writeFileSync(path.join(dir, `${branch}.json`), JSON.stringify({ branch, products: branchProducts }));
  console.log(`Wrote ${branchProducts.length} ${branch} products`);
}
console.log(`Wrote ${products.length} products across ${CATEGORIES.length} categories to ${dir}`);
