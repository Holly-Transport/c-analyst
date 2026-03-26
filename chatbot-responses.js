// All RAG logic runs server-side. This module is a thin client for /chat.

export async function getServerResponse(prompt, history, password) {
    const res = await fetch('/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: prompt, history, password })
    });

    if (res.status === 401) {
        const err = new Error('Unauthorized');
        err.status = 401;
        throw err;
    }

    if (!res.ok) {
        throw new Error(`Server error: ${res.status}`);
    }

    return res.json(); // { answer, sources }
}

export function getStaticResponse() {
    return "Sorry - the chatbot is unavailable right now. Please try again later.";
}
