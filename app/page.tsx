"use client";

import { useState } from "react";

type ApiResponse = {
  success?: boolean;
  file?: string;
  error?: string;
};

export default function Home() {
  const [pageUrl, setPageUrl] = useState<string>("");
  const [limit, setLimit] = useState<number>(3);

  const [result, setResult] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const capture = async () => {
    setLoading(true);

    const res = await fetch("/api/capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pageUrl,
        limit,
      }),
    });

    const data: ApiResponse = await res.json();
    setResult(data);

    setLoading(false);
  };

  return (
    <main style={{ padding: 40 }}>
      <h1>📸 Facebook Capture Tool (TS)</h1>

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
          max={10}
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

      {/* ✅ Result */}
      {result?.file && (
        <div>
          <h2>✅ Screenshot Output:</h2>

          <img
            src={result.file}
            width={800}
            alt="capture"
            style={{
              border: "1px solid #ccc",
              marginTop: "15px",
            }}
          />
        </div>
      )}

      {/* ✅ Error */}
      {result?.error && (
        <p style={{ color: "red" }}>
          ❌ Error: {result.error}
        </p>
      )}
    </main>
  );
}
