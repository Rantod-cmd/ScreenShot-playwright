const { chromium } = require("playwright");
async function test() {
    console.log("Launching...");
    const browser = await chromium.launch({ headless: true });
    console.log("Launched!");
    await browser.close();
}
test().catch(err => console.error(err));
