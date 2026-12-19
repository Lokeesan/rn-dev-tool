import { applyDefaultHeadersToRequest } from "../src/lib/defaultHeaders";
import { generateCurl } from "../src/lib/generateCurl";
import { parseRequestFromSearchParams } from "../src/lib/urlRequestParams";

const body = JSON.stringify(
  {
    vendor_id: 770,
    platform_id: 112,
    treasureId: null,
    country_code: 1,
    currency_code: "QAR",
    AppVersion: "3.8.0",
    language_id: 0,
    location_id: 66,
    latitude: 25.387521865388774,
    longitude: 51.52135221534207,
  },
  null,
  2,
);

const targetUrl =
  "https://qa-api-customer-2.rafeeq.xyz/api/customer/v3/order-product/vendor/history";

const sp = new URLSearchParams();
sp.set("url", targetUrl);
sp.set("method", "POST");
sp.set("body", body);

const encodedStudioUrl = `http://localhost:8888?${sp.toString()}`;
console.log("=== Encoded studio URL (use this in the browser) ===");
console.log(`${encodedStudioUrl.slice(0, 100)}...\n`);

const search = new URL(encodedStudioUrl).searchParams;
const parsed = parseRequestFromSearchParams(search);
if (!parsed) {
  console.error("Parse failed");
  process.exit(1);
}

console.log("=== Parsed ===");
console.log("method:", parsed.method);
console.log("url:", parsed.url);
console.log("body length:", parsed.body?.length);

const withDefaults = applyDefaultHeadersToRequest(parsed);

async function main() {
console.log("\n=== Proxy request ===");
const proxyRes = await fetch("http://localhost:8888/api/proxy", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    method: withDefaults.method,
    url: withDefaults.url,
    headers: withDefaults.headers,
    body: withDefaults.body,
    followRedirects: withDefaults.followRedirects,
  }),
});

const proxyJson = (await proxyRes.json()) as {
  error?: string;
  status?: number;
  statusText?: string;
  timeMs?: number;
  body?: string;
};

console.log("Proxy HTTP:", proxyRes.status);
if (proxyJson.error) {
  console.log("Error:", proxyJson.error);
} else {
  console.log("Upstream:", proxyJson.status, proxyJson.statusText);
  console.log("Time ms:", proxyJson.timeMs);
  console.log("Response preview:\n", String(proxyJson.body).slice(0, 1000));
}

console.log("\n=== cURL snippet ===");
console.log(generateCurl(withDefaults).slice(0, 400) + "...");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
