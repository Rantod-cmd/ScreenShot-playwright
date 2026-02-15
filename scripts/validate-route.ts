import { POST } from "../app/api/capture/route";

console.log("Import successful. Manual testing...");

async function test() {
    try {
        const req = new Request("http://localhost/api/capture", {
            method: "POST",
            body: JSON.stringify({ pageUrl: "https://example.com", limit: 1 })
        });
        const res = await POST(req);
        console.log("Response Status:", res.status);
    } catch (e: any) {
        console.error("CRASH:", e);
    }
}

test();
