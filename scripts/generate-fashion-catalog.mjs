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
// Image pools keyed by garment/product type. Every Unsplash ID below was
// visually verified (contact-sheet check, 2026-12-31) to show that type:
// e.g. smartwatch photos for watches, tablet photos for iPads. Do NOT
// collapse these into one rotating pool -- that put perfume photos on
// Apple Watches and MacBook photos on iPads.
const FASHION_IMAGE_POOLS = {
  "t-shirt": ["1521572163474-6864f9cf17ab", "1576566588028-4147f3842f27"],
  shirt: ["1596755094514-f87e34085b2c", "1564257631407-4deb1f99d992"],
  polo: ["1586363104862-3a5e2ab60d99", "1523381210434-271e8be1f52b"],
  jeans: ["1542272604-787c3835535d", "1475178626620-a4d074967452"],
  chinos: ["1473966968600-fa801b869a1a", "1544441893-675973e31985"],
  trousers: ["1594633312681-425c7b97ccd1", "1584865288642-42078afe6942"],
  shorts: ["1591195853828-11db59a44f6b", "1475178626620-a4d074967452"],
  joggers: ["1515886657613-9f3515b0c78f", "1552902865-b72c031ac5ea"],
  skirt: ["1496747611176-843222e1e57c", "1509631179647-0177331693ae"],
  leggings: ["1552196563-55cd4e45efb3", "1506629082955-511b1aa562c8"],
  top: ["1503342217505-b0a15ec3261c", "1495385794356-15371f348c31"],
  blouse: ["1564257631407-4deb1f99d992", "1529139574466-a303027c1d8b"],
  dress: ["1595777457583-95e059d581b8", "1496747611176-843222e1e57c"],
  jacket: ["1551028719-00167b16eac5", "1591047139829-d91aecb6caea"],
  hoodie: ["1556821840-3a63f95609a7", "1509942774463-acf339cf87d5"],
  sweatshirt: ["1578681994506-b8f463449011", "1529139574466-a303027c1d8b"],
  sweater: ["1434389677669-e08b4cac3105", "1620799140408-edc6dcb6d633"],
  cardigan: ["1445205170230-053b83016050", "1489987707025-afc232f7ea0f"],
  coat: ["1544022613-e87ca75a784a", "1539109136881-3be0616acf4b", "1487222477894-8943e31ef7b2"],
  sneakers: ["1549298916-b41d501d3772", "1600185365483-26d7a4cc7519", "1552346154-21d32810aba3"],
  loafers: ["1560343090-f0409e92791a", "1533867617858-e7b97e060509"],
  boots: ["1520639888713-7851133b1ed0", "1614252235316-8c857d38b5f4"],
  sandals: ["1603487742131-4160ec999306", "1543163521-1bf539c55dd2"],
  heels: ["1543163521-1bf539c55dd2", "1596703263926-eb0762ee17e4"],
  flats: ["1614252235316-8c857d38b5f4", "1533867617858-e7b97e060509"],
  "school shoes": ["1614252235316-8c857d38b5f4", "1552346154-21d32810aba3"],
  watch: ["1523275335684-37898b6baf30", "1524592094714-0f0654e20314"],
  belt: ["1624222247344-550fb60583dc", "1627123424574-724758594e93"],
  wallet: ["1627123424574-724758594e93", "1584917865442-de89df76afd3"],
  cap: ["1588850561407-ed78c282e89b", "1521369909029-2afed882baee"],
  sunglasses: ["1572635196237-14b3f281503f", "1511499767150-a48a237f0083"],
  handbag: ["1584917865442-de89df76afd3", "1548036328-c9fa89d128fa"],
  earrings: ["1573408301185-9146fe634ad0", "1611591437281-460bfbe1220a"],
  scarf: ["1520903920243-00d872a2d1c9", "1601924994987-69e26d50dc26"],
  backpack: ["1553062407-98eeb64c6a62", "1548036328-c9fa89d128fa"],
  headband: ["1611591437281-460bfbe1220a", "1573408301185-9146fe634ad0"],
  "hair clips": ["1573408301185-9146fe634ad0", "1611591437281-460bfbe1220a"],
};
const unsplashUrl = (id) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=900&q=80&bg=white`;
// Two DISTINCT images from the type pool, deterministic per product seed.
function pickImages(pool, seed) {
  const first = seed % pool.length;
  const second = (first + 1 + (seed % (pool.length - 1))) % pool.length;
  return [unsplashUrl(pool[first]), unsplashUrl(pool[second])];
}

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
      images: pickImages(FASHION_IMAGE_POOLS[template.type] ?? FASHION_IMAGE_POOLS["t-shirt"], serial + fnv1a(leaf.slug)),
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


// --- Electronics, furniture, home expansion ---
// Per-product-type pools for electronics/furniture/home (visually verified
// IDs, see FASHION_IMAGE_POOLS note). The model name decides the pool, so an
// Apple Watch always gets a smartwatch photo and an iPad a tablet photo.
const PRODUCT_IMAGE_POOLS = {
  macbook: ["1517336714731-489689fd1ca8", "1496181133206-80ce9b88a853", "1618410320928-25228d811631"],
  laptop: ["1541807084-5c52b6b3adef", "1593642632823-8f785ba67e45", "1531297484001-80022131f5a1", "1525547719571-a2d4ac8945e2"],
  imac: ["1527443224154-c4a3942d3acf", "1585792180666-f7347c490ee2", "1547082299-de196ea013d6"],
  iphone: ["1510557880182-3d4d3cba35a5", "1607936854279-55e8a4c64888", "1616348436168-de43ad0db179", "1591337676887-a217a6970a8a", "1605236453806-6ff36851218e", "1580910051074-3eb694886505", "1511707171634-5f897ff02aa9"],
  android: ["1610945415295-d9bbf067e59c", "1598327105666-5b89351aff97", "1567581935884-3349723552ca"],
  tablet: ["1544244015-0df4b3ffc6b0", "1561154464-82e9adf32764", "1611532736597-de2d4265fba3", "1589739900243-4b52cd9b104e"],
  smartwatch: ["1546868871-7041f2a55e12", "1579586337278-3befd40fd17a", "1508685096489-7aacd43bd3b1", "1434494878577-86c23bcb06b9", "1617043786394-f977fa12eddf"],
  headphones: ["1505740420928-5e560c06d30e", "1583394838336-acd977736f90", "1546435770-a3e426bf472b"],
  earbuds: ["1590658268037-6bf12165a8df", "1572569511254-d8f925fe2cbb", "1600294037681-c80b4cb5b434"],
  speaker: ["1608043152269-423dbba4e7e1", "1545454675-3531b543be5d"],
  gpu: ["1591488320449-011701bb6704", "1587202372634-32705e3bf49c"],
  cpu: ["1591799264318-7e6ef8ddb7ea", "1624705002806-5d72df19c3ad"],
  ssd: ["1597852074816-d933c7d2b988", "1597872200969-2b65d56bd16b"],
  ram: ["1541029071515-84cc54f84dc5", "1587831990711-23ca6441447b"],
  cabinet: ["1595428774223-ef52624120d2", "1558997519-83ea9252edf8", "1556911220-bff31c812dba"],
  sofa: ["1555041469-a586c61ea9bc", "1540574163026-643ea20ade25", "1493663284031-b7e3aefcae8e"],
  table: ["1519710164239-da123dc03ef4", "1577140917170-285929fb55b7", "1524758631624-e2822e304c36"],
  chair: ["1503602642458-232111445657", "1567538096630-e0c55bd6374c", "1592078615290-033ee584e267", "1581539250439-c96689b516dd", "1519947486511-46149fa0a254"],
  bed: ["1505693416388-ac5ce068fe85", "1540518614846-7eded433c457"],
  lamp: ["1507473885765-e6ed057f782c", "1513506003901-1e6a229e2d15"],
  bedsheet: ["1522771739844-6a9f6d5f14af", "1567016432779-094069958ea5"],
  pillow: ["1584100936595-c0654b55a2e2", "1505693416388-ac5ce068fe85"],
  cookware: ["1590794056226-79ef3a8147e1", "1556911220-bff31c812dba"],
  dinner: ["1610701596007-11502861dcfa", "1603199506016-b9a594b593c0"],
  kettle: ["1594213114663-d94db9b17125", "1570222094114-d054a817e56b"],
  airfryer: ["1574269909862-7e1d70bb8078", "1585515320310-259814833e62"],
  vacuum: ["1558317374-067fb5f30001", "1586023492125-27b2c045efd7"],
  clock: ["1563861826100-9cb868fdbe1c", "1499933374294-4584851497cc"],
  towel: ["1620626011761-996317b8d101", "1584100936595-c0654b55a2e2"],
  storage: ["1595246140625-573b715d11dc", "1594620302200-9a762244a156"],
};
function modelImagePool(model) {
  const m = model.toLowerCase();
  if (m.includes("macbook")) return PRODUCT_IMAGE_POOLS.macbook;
  if (m.includes("imac")) return PRODUCT_IMAGE_POOLS.imac;
  if (m.includes("iphone")) return PRODUCT_IMAGE_POOLS.iphone;
  if (m.includes("ipad") || m.includes("galaxy tab")) return PRODUCT_IMAGE_POOLS.tablet;
  if (m.includes("watch")) return PRODUCT_IMAGE_POOLS.smartwatch;
  if (m.includes("airpods")) return PRODUCT_IMAGE_POOLS.earbuds;
  if (m.includes("headphones")) return PRODUCT_IMAGE_POOLS.headphones;
  if (m.includes("speaker")) return PRODUCT_IMAGE_POOLS.speaker;
  if (m.includes("gpu")) return PRODUCT_IMAGE_POOLS.gpu;
  if (m.includes("cpu")) return PRODUCT_IMAGE_POOLS.cpu;
  if (m.includes("ssd")) return PRODUCT_IMAGE_POOLS.ssd;
  if (m.includes("ram")) return PRODUCT_IMAGE_POOLS.ram;
  if (m.includes("cabinet") || m.includes("bookshelf")) return PRODUCT_IMAGE_POOLS.cabinet;
  if (m.includes("sofa") || m.includes("recliner")) return PRODUCT_IMAGE_POOLS.sofa;
  if (m.includes("table")) return PRODUCT_IMAGE_POOLS.table;
  if (m.includes("chair")) return PRODUCT_IMAGE_POOLS.chair;
  if (m.includes("bedsheet")) return PRODUCT_IMAGE_POOLS.bedsheet;
  if (m.includes("bed")) return PRODUCT_IMAGE_POOLS.bed;
  if (m.includes("lamp")) return PRODUCT_IMAGE_POOLS.lamp;
  if (m.includes("pillow")) return PRODUCT_IMAGE_POOLS.pillow;
  if (m.includes("cookware")) return PRODUCT_IMAGE_POOLS.cookware;
  if (m.includes("dinner")) return PRODUCT_IMAGE_POOLS.dinner;
  if (m.includes("kettle")) return PRODUCT_IMAGE_POOLS.kettle;
  if (m.includes("air fryer")) return PRODUCT_IMAGE_POOLS.airfryer;
  if (m.includes("vacuum")) return PRODUCT_IMAGE_POOLS.vacuum;
  if (m.includes("clock")) return PRODUCT_IMAGE_POOLS.clock;
  if (m.includes("towel")) return PRODUCT_IMAGE_POOLS.towel;
  if (m.includes("storage")) return PRODUCT_IMAGE_POOLS.storage;
  if (/(samsung|pixel|oneplus|xiaomi|nothing|iqoo|realme|vivo)/.test(m)) return PRODUCT_IMAGE_POOLS.android;
  return PRODUCT_IMAGE_POOLS.laptop;
}
const EXTRA_GROUPS=[
 {root:"electronics",rootName:"Electronics",file:"electronics-computers",leaf:"laptops",leafName:"Laptops",count:700,price:[54990,349990],variants:["256GB","512GB","1TB"],models:["Apple MacBook Air M2 13-inch","Apple MacBook Air M3 13-inch","Apple MacBook Air M4 13-inch","Apple MacBook Air M3 15-inch","Apple MacBook Pro M3 14-inch","Apple MacBook Pro M4 14-inch","Apple MacBook Pro M4 Pro 14-inch","Apple MacBook Pro M4 Max 16-inch","Apple iMac M3 24-inch","Apple iMac M4 24-inch","Dell XPS 13","HP Spectre x360 14","Lenovo ThinkPad X1 Carbon","Asus Zenbook 14 OLED","MSI Katana 15 Gaming Laptop"],colors:["Silver","Space Gray","Midnight","Starlight","Black"]},
 {root:"electronics",rootName:"Electronics",file:"electronics-phones",leaf:"phones",leafName:"Phones",count:900,price:[9999,159999],variants:["128GB","256GB","512GB"],models:["Apple iPhone X","Apple iPhone XR","Apple iPhone 11","Apple iPhone 12","Apple iPhone 12 Pro","Apple iPhone 12 Mini","Apple iPhone 13","Apple iPhone 13 Mini","Apple iPhone 14","Apple iPhone 14 Pro","Apple iPhone 15","Apple iPhone 15 Pro Max","Apple iPhone 16","Apple iPhone 16 Pro","Samsung Galaxy S24","Samsung Galaxy S24 Ultra","Google Pixel 8","Google Pixel 9 Pro","OnePlus 12","Xiaomi 14","Nothing Phone 2","iQOO 12","Realme GT 6","Vivo X100"],colors:["Black","White","Blue","Titanium","Green","Purple"]},
 {root:"electronics",rootName:"Electronics",file:"electronics-components",leaf:"components",leafName:"Components",count:600,price:[4999,199999],variants:["Standard","OC Edition","Pro"],models:["NVIDIA GeForce RTX 4060 GPU","NVIDIA GeForce RTX 4070 GPU","NVIDIA GeForce RTX 4070 Ti Super GPU","NVIDIA GeForce RTX 4080 Super GPU","NVIDIA GeForce RTX 4090 GPU","AMD Radeon RX 7800 XT GPU","Intel Core i5-13400F CPU","Intel Core i7-14700K CPU","Intel Core i9-14900K CPU","AMD Ryzen 5 7600 CPU","AMD Ryzen 7 7800X3D CPU","AMD Ryzen 9 7950X CPU","Samsung 990 Pro 1TB SSD","WD Black SN850X 2TB SSD","Corsair Vengeance 32GB DDR5 RAM","G.Skill Trident Z5 64GB DDR5 RAM"],colors:["Black","White","Silver"]},
 {root:"electronics",rootName:"Electronics",file:"electronics-audio",leaf:"audio-tablets",leafName:"Audio and Tablets",count:400,price:[2999,129999],variants:["Wi-Fi","Wi-Fi + Cellular","Standard"],models:["Apple iPad Air M2","Apple iPad Pro M4 11-inch","Apple iPad 10th Gen","Samsung Galaxy Tab S9","Apple AirPods Pro 2","Sony WH-1000XM5 Headphones","Bose QuietComfort Ultra Headphones","JBL Flip 6 Speaker","Apple Watch Series 10","Samsung Galaxy Watch 7"],colors:["Black","White","Silver","Blue"]},
 {root:"furniture",rootName:"Furniture",file:"furniture-living",leaf:"furniture",leafName:"Furniture",count:700,price:[4999,149999],variants:["Single","Double","King","3-Seater","5-Seater"],models:["Sheesham Wood Cabinet","Teak Storage Cabinet","Modern Wardrobe Cabinet","3-Seater Fabric Sofa","L-Shaped Corner Sofa","Leather Recliner Sofa","Solid Wood Dining Table","Marble Coffee Table","Study Table with Drawers","Ergonomic Office Chair","Wooden Dining Chair Set","Queen Size Bed with Storage","King Size Upholstered Bed","Bookshelf with Cabinets","TV Unit Cabinet","Shoe Cabinet"],colors:["Walnut","Teak","White","Gray","Beige","Black"]},
 {root:"furniture",rootName:"Furniture",file:"furniture-bedroom",leaf:"furniture",leafName:"Furniture",count:700,price:[4999,149999],variants:["Single","Double","King","3-Seater","5-Seater"],models:["Sheesham Wood Cabinet","Teak Storage Cabinet","Modern Wardrobe Cabinet","3-Seater Fabric Sofa","L-Shaped Corner Sofa","Leather Recliner Sofa","Solid Wood Dining Table","Marble Coffee Table","Study Table with Drawers","Ergonomic Office Chair","Wooden Dining Chair Set","Queen Size Bed with Storage","King Size Upholstered Bed","Bookshelf with Cabinets","TV Unit Cabinet","Shoe Cabinet"],colors:["Walnut","Teak","White","Gray","Beige","Black"]},
 {root:"home",rootName:"Home",file:"home",leaf:"home-essentials",leafName:"Home Essentials",count:800,price:[499,49999],variants:["Standard","Large","Set of 2","Set of 4"],models:["Ceramic Table Lamp","LED Floor Lamp","Cotton Bedsheet Set","Memory Foam Pillow","Non-Stick Cookware Set","Stainless Steel Dinner Set","Electric Kettle 1.8L","Air Fryer 5L","Robot Vacuum Cleaner","Wall Clock","Cotton Bath Towel Set","Storage Organizer Box"],colors:["White","Gray","Beige","Black","Blue"]},
];
const extraFiles=[];
for(const g of EXTRA_GROUPS){
  if(!CATEGORIES.some(c=>c.slug===g.root))CATEGORIES.push({slug:g.root,name:g.rootName,parent:null,description:`${g.rootName} at ShopGrade.`});
  const leafSlug=`${g.root}-${g.leaf}`;
  if(!CATEGORIES.some(c=>c.slug===leafSlug))CATEGORIES.push({slug:leafSlug,name:g.leafName,parent:g.root,description:`${g.leafName} at ShopGrade.`});
  extraFiles.push(g.file);
  for(let i=0;i<g.count;i++){
    const model=g.models[i%g.models.length];
    const color=g.colors[(i+fnv1a(g.file))%g.colors.length];
    const variant=g.variants[i%g.variants.length];
    const finish=["Matte","Gloss","Satin","Textured","Polished","Brushed","Classic","Modern","Premium","Essential","Studio","Urban","Minimal","Bold","Signature","Heritage","Everyday","Weekend","Seasonal","Limited"][Math.floor(i/3)%20];
    const name=`${model} ${color} ${variant} ${finish}${i>=60?` Series ${Math.floor(i/60)+1}`:""}`;
    const random=rng(fnv1a(`${g.file}:${i}:${model}`));
    const priceRupees=Math.max(g.price[0],Math.round((g.price[0]+random()*(g.price[1]-g.price[0]))/10)*10-1);
    const priceMinor=priceRupees*100;
    const discount=random()<0.4?[10,15,20,25][Math.floor(random()*4)]:0;
    const compareAtPriceMinor=discount?Math.ceil(priceRupees/(1-discount/100)/10)*10*100-100:null;
    const id=`sgx${String(serial+1).padStart(5,"0")}`;
    const slug=`${slugify(name)}-${serial+1}`;
    const variants=g.variants.map((v,vi)=>({size:v,sku:`SG-${id.toUpperCase()}-${vi}`,stock:3+Math.floor(rng(fnv1a(id+v))()*20),priceMinor:Math.round(priceMinor*(1+vi*0.15)),compareAtPriceMinor}));
    products.push({id,name,slug,brand:model.split(" ")[0],categorySlug:leafSlug,categoryPath:`${g.root}/${g.leaf}`,priceMinor,compareAtPriceMinor,currency:"INR",images:pickImages(modelImagePool(model),serial+fnv1a(model)),description:`${name} shown against a white background. Genuine ${g.leafName.toLowerCase()} product with ${variant} configuration in ${color}. Includes manufacturer warranty and ShopGrade quality check.`,stock:variants.reduce((a,v)=>a+v.stock,0),rating:(3.9+random()).toFixed(1),reviewCount:10+Math.floor(random()*900),tags:[g.root,g.leaf],attributes:{Category:g.leafName,Model:model,Colour:color,Variant:variant,Brand:model.split(" ")[0]},variants,_file:g.file});
    serial+=1;
  }
}

const branches = ["men", "women", "boys", "girls", ...extraFiles];
const document = {
  schemaVersion: 2,
  generatedAt: "2026-12-31T00:00:00.000Z",
  title: "ShopGrade Catalog",
  description:
    `Curated ${products.length}-product catalog covering fashion, electronics, furniture and home. Products are split per branch file in this directory.`,
  categories: CATEGORIES,
  branches,
  products: [],
};

const dir = path.join(process.cwd(), "data/catalog");
writeFileSync(path.join(dir, "fashion-catalog.json"), `${JSON.stringify(document, null, 2)}\n`);
for (const branch of branches) {
  const branchProducts = products.filter((product) => product._file ? product._file === branch : product.categoryPath.startsWith(`fashion/${branch}/`)).map(({ _file, ...rest }) => rest);
  writeFileSync(path.join(dir, `${branch}.json`), JSON.stringify({ branch, products: branchProducts }));
  console.log(`Wrote ${branchProducts.length} ${branch} products`);
}
console.log(`Wrote ${products.length} products across ${CATEGORIES.length} categories to ${dir}`);
