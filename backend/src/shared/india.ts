/** ApplyPilot only lists jobs in India. Pure functions; no network or database. */
const word = (names: string[]) => new RegExp(`\\b(?:${names.join("|")})\\b`, "i");

const INDIAN_PLACES = word([
  "india", "bharat", "andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh", "goa", "gujarat", "haryana", "himachal pradesh", "jharkhand",
  "karnataka", "kerala", "madhya pradesh", "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland", "odisha", "orissa", "punjab", "rajasthan", "sikkim",
  "tamil ?nadu", "telangana", "tripura", "uttar pradesh", "uttarakhand", "west bengal", "delhi", "ncr", "jammu", "kashmir", "ladakh", "puducherry", "pondicherry", "chandigarh",
  "bangalore", "bengaluru", "mumbai", "bombay", "navi mumbai", "thane", "pune", "chennai", "madras", "kolkata", "calcutta", "hyderabad", "secunderabad", "gurgaon", "gurugram",
  "noida", "ghaziabad", "faridabad", "ahmedabad", "gandhinagar", "surat", "vadodara", "rajkot", "jaipur", "udaipur", "jodhpur", "indore", "bhopal", "nagpur", "nashik", "aurangabad",
  "lucknow", "kanpur", "varanasi", "agra", "patna", "ranchi", "bhubaneswar", "cuttack", "raipur", "guwahati", "kochi", "cochin", "trivandrum", "thiruvananthapuram", "kozhikode",
  "coimbatore", "madurai", "tiruchirappalli", "trichy", "hosur", "mysore", "mysuru", "mangalore", "mangaluru", "hubli", "visakhapatnam", "vizag", "vijayawada", "mohali", "ludhiana", "amritsar", "dehradun",
]);
const OTHER_COUNTRIES = word([
  "usa", "u\\.s\\.a?", "united states", "america", "canada", "mexico", "brazil", "argentina", "united kingdom", "england", "scotland", "ireland", "france", "germany", "netherlands", "belgium",
  "spain", "portugal", "italy", "switzerland", "austria", "poland", "romania", "ukraine", "sweden", "norway", "denmark", "finland", "russia", "turkey", "israel", "egypt", "nigeria", "kenya",
  "south africa", "uae", "united arab emirates", "dubai", "abu dhabi", "sharjah", "saudi arabia", "riyadh", "jeddah", "qatar", "doha", "kuwait", "bahrain", "oman", "muscat", "pakistan",
  "bangladesh", "sri lanka", "nepal", "china", "hong kong", "taiwan", "japan", "tokyo", "korea", "singapore", "malaysia", "kuala lumpur", "indonesia", "philippines", "thailand", "vietnam",
  "australia", "sydney", "melbourne", "new zealand", "london", "berlin", "paris", "amsterdam", "toronto", "vancouver", "new york", "san francisco", "california", "texas",
]);

/**
 * Whether a posting's location is in India. "India or Singapore" counts; "Hyderabad, Pakistan" doesn't.
 * A plain "Remote", or a town not on the list, counts too, because every source is asked for India only.
 */
export function inIndia(location: string) {
  if (/\bindia\b/i.test(location)) return true;
  if (/\b(?:US|UK)\b/.test(location) || OTHER_COUNTRIES.test(location)) return false;
  if (INDIAN_PLACES.test(location)) return true;
  return !/, [A-Z]{2}(?:\s+\d{5})?$/.test(location.trim()); // "Austin, TX"
}

/** A salary in another currency gives away a job abroad. */
export const foreignSalary = (salary = "") => !/₹|\bINR\b|\bRs\b/i.test(salary) && /[$£€]|\b(?:USD|GBP|EUR|CAD|AUD|AED|SGD|SAR|QAR)\b/.test(salary);

/** "₹12L" (lakh), or "₹45k" below one lakh. */
export const rupees = (amount: number) => (amount >= 100_000 ? `₹${+(amount / 100_000).toFixed(1)}L` : `₹${Math.round(amount / 1000)}k`);
/** "₹10L–₹30L", "₹25L" when both ends are the same, "Up to ₹8L" without a minimum. */
export function rupeeRange(min: number, max: number) {
  const [low, high] = [rupees(min), rupees(max)];
  return min <= 0 ? `Up to ${high}` : low === high ? high : `${low}–${high}`;
}
