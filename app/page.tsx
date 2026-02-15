"use client";

import { useState } from "react";

type ApiResponse = {
  success?: boolean;
  files?: string[];
  error?: string;
};

export default function Home() {
  const [pageUrl, setPageUrl] = useState("");
  const [limit, setLimit] = useState(3);

  const [result, setResult] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const capture = async () => {
    setLoading(true);

    const res = await fetch("/api/capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pageUrl, limit }),
    });

    const data: ApiResponse = await res.json();
    setResult(data);

    setLoading(false);
  };

  return (
    <main style={{ padding: 40 }}>
      <h1>🏠 Facebook Post Capture Tool</h1>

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

      <br />
      <br />

      <label>
        จำนวนโพสต์:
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
          <h2>✅ Captured Posts ({result.files.length})</h2>

          {result.files.map((file, index) => (
            <div key={index} style={{ marginBottom: 30 }}>
              <h3>Post #{index + 1}</h3>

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
