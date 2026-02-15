"use client";

import { useState } from "react";

type ApiResponse = {
    success?: boolean;
    files?: string[];
    error?: string;
};

export default function CommentCapturePage() {
    const [pageUrl, setPageUrl] = useState("");
    const [limit, setLimit] = useState(5);

    const [result, setResult] = useState<ApiResponse | null>(null);
    const [loading, setLoading] = useState(false);

    const capture = async () => {
        setLoading(true);
        setResult(null);

        try {
            const res = await fetch("/api/capture_comment", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ pageUrl, limit }),
            });

            const data: ApiResponse = await res.json();
            setResult(data);
        } catch (err) {
            setResult({ error: "Failed to connect to API" });
        } finally {
            setLoading(false);
        }
    };

    return (
        <main style={{ padding: 40 }}>
            <h1>💬 Facebook Comment Capture Tool</h1>

            <input
                style={{
                    width: "650px",
                    padding: "10px",
                    marginTop: "10px",
                }}
                placeholder="Facebook Post URL (e.g., https://www.facebook.com/username/posts/123...)"
                value={pageUrl}
                onChange={(e) => setPageUrl(e.target.value)}
            />

            <br />
            <br />

            <label>
                จำนวนคอมเมนต์:
                <input
                    type="number"
                    min={1}
                    max={50}
                    value={limit}
                    style={{ marginLeft: 10 }}
                    onChange={(e) => setLimit(Number(e.target.value))}
                />
            </label>

            <br />
            <br />

            <button
                onClick={capture}
                style={{
                    padding: "10px 20px",
                    cursor: "pointer",
                }}
            >
                {loading ? "Capturing..." : "📷 Capture"}
            </button>

            <hr />

            {/* ✅ Output */}
            {result?.files && (
                <div>
                    <h2>✅ Captured Comments ({result.files.length})</h2>

                    {result.files.map((file, index) => (
                        <div key={index} style={{ marginBottom: 30 }}>
                            <h3>Comment #{index + 1}</h3>

                            <img
                                src={file}
                                width={800}
                                style={{
                                    border: "1px solid #ccc",
                                    marginTop: "10px",
                                }}
                            />
                        </div>
                    ))}
                </div>
            )}

            {/* ✅ Error */}
            {result?.error && (
                <p style={{ color: "red" }}>❌ Error: {result.error}</p>
            )}
        </main>
    );
}

