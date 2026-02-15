const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

async function diagnose(url) {
    console.log(`Diagnosing: ${url}`);

    const browser = await chromium.launch({ headless: true });
    const statePath = path.join(process.cwd(), "cookies", "state.json");
    const cookiesPath = path.join(process.cwd(), "cookies", "facebook.json");

    const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        storageState: fs.existsSync(statePath) ? statePath : undefined
    });

    if (!fs.existsSync(statePath) && fs.existsSync(cookiesPath)) {
        console.log("Injecting cookies...");
        const cookies = JSON.parse(fs.readFileSync(cookiesPath, "utf-8"));
        const mappedCookies = cookies.map(c => {
            let sameSite = c.sameSite;
            if (sameSite === "no_restriction") sameSite = "None";
            if (sameSite && !["Strict", "Lax", "None"].includes(sameSite)) {
                sameSite = "Lax";
            }
            return {
                ...c,
                expires: c.expirationDate || c.expiry || -1,
                sameSite: sameSite || "Lax"
            };
        });
        await context.addCookies(mappedCookies);
    }

    const page = await context.newPage();
    console.log("Navigating...");
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });

    // Wait for content and scroll
    console.log("Waiting and scrolling...");
    await page.waitForTimeout(5000);
    await page.mouse.wheel(0, 1000);
    await page.waitForTimeout(5000);

    console.log("Analyzing DOM...");

    const stats = await page.evaluate(() => {
        const getSelectorStats = (selector) => {
            const els = document.querySelectorAll(selector);
            return {
                selector,
                count: els.length,
                samples: Array.from(els).slice(0, 3).map(el => ({
                    tag: el.tagName,
                    classes: el.className,
                    id: el.id,
                    text: (el.textContent || "").substring(0, 100).replace(/\n/g, " "),
                    role: el.getAttribute("role"),
                    ariaLabel: el.getAttribute("aria-label"),
                    dataPagelet: el.getAttribute("data-pagelet")
                }))
            };
        };

        return [
            getSelectorStats('[role="article"]'),
            getSelectorStats('div[data-pagelet^="FeedUnit"]'),
            getSelectorStats('.x1yzt60o.x1n2onr6.xh8yej3'),
            getSelectorStats('[data-ad-rendering-role="story_message"]'),
            getSelectorStats('[data-ad-comet-preview="message"]'),
            getSelectorStats('h3'),
            getSelectorStats('div[role="main"]')
        ];
    });

    console.log("--- DIAGNOSTIC RESULTS ---");
    fs.writeFileSync("public/diagnose-stats.json", JSON.stringify(stats, null, 2));
    console.log("Diagnostic stats saved to public/diagnose-stats.json");

    await page.screenshot({ path: "public/diagnose-results.png", fullPage: true });
    console.log("Diagnostic screenshot saved to public/diagnose-results.png");

    const snippet = await page.evaluate(() => {
        const article = document.querySelector('[role="article"]') || document.querySelector('div[data-pagelet^="FeedUnit"]');
        if (article) {
            return article.outerHTML.substring(0, 3000);
        }
        return "No article found";
    });

    fs.writeFileSync("public/diagnose-snippet.html", snippet);
    console.log("HTML snippet saved to public/diagnose-snippet.html");

    await browser.close();
}

const targetUrl = process.argv[2] || "https://www.facebook.com/CPUCore2Duo";
diagnose(targetUrl).catch(err => {
    console.error("DIAGNOSE ERROR:", err);
    process.exit(1);
});
