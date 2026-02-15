import { fetch } from "bun";

async function testCapture() {
    // Get limit from args if provided, default to 3
    const args = process.argv.slice(2);
    const limitArg = args.find(a => a.startsWith('--limit='));
    const limit = limitArg ? parseInt(limitArg.split('=')[1]) : 3;

    const urlArg = args.find(a => a.startsWith('--url='));
    const targetUrl = urlArg ? urlArg.split('=')[1] : "https://www.facebook.com/comcraft.ds";

    console.log(`Testing capture for: ${targetUrl} (Limit: ${limit})`);

    try {
        const response = await fetch("http://localhost:3000/api/capture", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                pageUrl: targetUrl,
                limit: limit,
            }),
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error(`Error: ${response.status} ${response.statusText}`);
            console.error("Response Body:", errorText);
            return;
        }

        const data = await response.json().catch(() => ({ error: "Failed to parse JSON" }));

        if (data.error) {
            console.error("API Error Response:", data);

            if (data.debug && data.debug.logs) {
                console.log("\n--- Server Debug Logs ---");
                data.debug.logs.forEach((log: string) => console.log(`  > ${log}`));
            }
            return;
        }

        console.log("Success! Captured posts:");
        if (data.files && Array.isArray(data.files)) {
            data.files.forEach((file: string, i: number) => {
                console.log(`  [${1 + i}] ${file}`);
            });
        }

        if (data.debug && data.debug.logs) {
            console.log("\n--- Server Debug Logs ---");
            data.debug.logs.forEach((log: string) => console.log(`  > ${log}`));
        }

        if (data.status === "partial_success") {
            console.warn("\nWarning: Partial success. Not all requested posts were captured.");
        }
    } catch (error) {
        console.error("Request failed:", error);
    }
}

testCapture();
