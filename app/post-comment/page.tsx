"use client";

import { useState } from "react";

export default function PostCommentPage() {
    const [pageUrl, setPageUrl] = useState("");
    const [limit, setLimit] = useState(3);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<{ success?: boolean; files?: string[]; error?: string } | null>(null);

    const capture = async () => {
        setLoading(true);
        setResult(null);

        try {
            const res = await fetch("/api/capture_post_comment", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ pageUrl, limit }),
            });

            const data = await res.json();
            setResult(data);
        } catch (err) {
            setResult({ error: "Failed to connect to API" });
        } finally {
            setLoading(false);
        }
    };

    return (
        <main style={{ padding: 40 }}>
            <h1>📝 Post + Comment Capture</h1>

            <input
                style={{
                    width: "650px",
                    padding: "10px",
                    marginTop: "10px",
                }}
                placeholder="Facebook Page URL"
                value={pageUrl}
                onChange={(e) => setPageUrl(e.target.value)}
            />

            <br /><br />

            <label>
                จำนวนโพสต์ (Posts Limit):
                <input
                    type="number"
                    min={1}
                    max={10}
                    value={limit}
                    style={{ marginLeft: 10 }}
                    onChange={(e) => setLimit(Number(e.target.value))}
                />
            </label>

            <br /><br />

            <button
                onClick={capture}
                style={{
                    padding: "10px 20px",
                    cursor: "pointer",
                    backgroundColor: "#007bff",
                    color: "white",
                    border: "none",
                    borderRadius: "5px",
                    fontSize: "16px"
                }}
            >
                {loading ? "Capturing..." : "📷 Start Capture"}
            </button>

            <hr />

            {/* ERROR */}
            {result?.error && (
                <p style={{ color: "red", fontWeight: "bold" }}>❌ Error: {result.error}</p>
            )}

            {/* RESULTS */}
            {result?.files && (
                <div>
                    <h2>✅ Captured Results ({result.files.length} files)</h2>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                        {result.files.map((file, index) => (
                            <div key={index}>
                                <strong>File #{index + 1}: {file.split('/').pop()}</strong>
                                <br />
                                <img
                                    src={file}
                                    style={{
                                        maxWidth: "100%",
                                        border: "1px solid #ccc",
                                        marginTop: "10px"
                                    }}
                                />
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </main>
    );
}
