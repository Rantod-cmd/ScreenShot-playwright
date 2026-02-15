
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

(async () => {
    const browser = await chromium.launch({
        headless: false,
        args: [
            "--disable-blink-features=AutomationControlled", // Match route.ts args
            "--window-position=0,0" // Match route.ts window position
        ]
    });
    const context = await browser.newContext({
        viewport: { width: 1920, height: 1080 },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36'
    });

    // Load cookies
    const cookiesPath = path.join(process.cwd(), 'cookies', 'facebook.json');
    if (fs.existsSync(cookiesPath)) {
        const cookies = JSON.parse(fs.readFileSync(cookiesPath, 'utf-8'));
        await context.addCookies(cookies);
        console.log(`Loaded ${cookies.length} cookies.`);
    } else {
        console.log("No cookies found. Proceeding without login.");
    }

    const page = await context.newPage();

    try {
        console.log("Navigating to target page...");
        await page.goto('https://www.facebook.com/comcraft.ds', { waitUntil: 'domcontentloaded' });

        console.log("Scrolling...");
        for (let i = 0; i < 5; i++) {
            await page.mouse.wheel(0, 1000);
            await page.waitForTimeout(1000);
        }

        console.log("Analyzing articles...");
        const articles = await page.evaluate(() => {
            const els = Array.from(document.querySelectorAll('[role="article"]'));
            return els.map((el, index) => {
                const rect = el.getBoundingClientRect();
                const text = (el as HTMLElement).innerText || "";
                const ariaLabel = el.getAttribute('aria-label') || "";
                const computedStyle = window.getComputedStyle(el);
                return {
                    index,
                    rect: { width: rect.width, height: rect.height, top: rect.top },
                    textLen: text.length,
                    textSample: text.substring(0, 50).replace(/\n/g, ' '),
                    ariaLabel,
                    display: computedStyle.display,
                    visibility: computedStyle.visibility,
                    className: el.className
                };
            });
        });

        console.log(`Found ${articles.length} articles.`);
        articles.forEach(a => {
            console.log(`Article ${a.index}: H=${a.rect.height}, T=${a.textLen} ("${a.textSample}"), Aria="${a.ariaLabel}", Disp=${a.display}, Vis=${a.visibility}`);
        });

        // Also check FeedUnit
        const feedUnits = await page.evaluate(() => {
            return Array.from(document.querySelectorAll('[data-pagelet^="FeedUnit"]')).length;
        });
        console.log(`Found ${feedUnits} FeedUnits.`);

    } catch (error) {
        console.error("Error:", error);
    } finally {
        await browser.close();
    }
})();
