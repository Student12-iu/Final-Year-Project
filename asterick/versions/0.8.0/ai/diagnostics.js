const byId = (id) => document.getElementById(id);
const textButton = byId("run-text");
const imageButton = byId("run-image");
const canvas = byId("sample-image");

const context = canvas.getContext("2d");
context.fillStyle = "#fff";
context.fillRect(0, 0, canvas.width, canvas.height);
context.fillStyle = "#d21f2b";
context.beginPath();
context.arc(128, 80, 48, 0, Math.PI * 2);
context.fill();

function show(id, value) {
    byId(id).textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

async function probe() {
    textButton.disabled = true;
    imageButton.disabled = true;
    show("page-api", `LanguageModel: ${typeof LanguageModel}; availability(): ${typeof LanguageModel !== "undefined" && typeof LanguageModel.availability === "function"}`);

    try {
        const reply = await chrome.runtime.sendMessage({ type: "ASTERICK_LANGUAGE_MODEL_CONTEXT_CHECK" });
        show("worker-api", reply || "No response from the service worker.");
    } catch (error) {
        show("worker-api", AsterickLanguageModel.errorInfo(error));
    }

    const [text, image] = await Promise.all([
        AsterickLanguageModel.availability("text"),
        AsterickLanguageModel.availability("image")
    ]);
    show("text-availability", text);
    show("image-availability", image);
    textButton.disabled = text.state !== "available";
    imageButton.disabled = image.state !== "available";
}

byId("refresh").addEventListener("click", probe);
textButton.addEventListener("click", async () => {
    textButton.disabled = true;
    show("text-result", "Creating a text session and running inference…");
    const result = await AsterickLanguageModel.run("text", "Reply with exactly this token and nothing else: ASTERICK_TEXT_OK");
    show("text-result", result);
    textButton.disabled = false;
});
imageButton.addEventListener("click", async () => {
    imageButton.disabled = true;
    show("image-result", "Creating an image session and running inference…");
    const result = await AsterickLanguageModel.run("image", "Describe the main shape and its color in this image in a few words.", canvas);
    show("image-result", result);
    imageButton.disabled = false;
});

probe();
