/* Modular Chrome Prompt API adapter. This module never downloads a model. */
(() => {
    const textOptions = Object.freeze({
        expectedInputs: [{ type: "text", languages: ["en"] }],
        expectedOutputs: [{ type: "text", languages: ["en"] }]
    });
    const imageOptions = Object.freeze({
        expectedInputs: [
            { type: "text", languages: ["en"] },
            { type: "image" }
        ],
        expectedOutputs: [{ type: "text", languages: ["en"] }]
    });

    function api() {
        return typeof LanguageModel === "undefined" ? null : LanguageModel;
    }

    function errorInfo(error) {
        return {
            name: error?.name || "Error",
            message: error?.message || String(error),
            requested: error?.requested ?? null,
            contextWindow: error?.contextWindow ?? null
        };
    }

    async function availability(modality = "text") {
        const languageModel = api();
        if (!languageModel?.availability) {
            return { state: "api-unavailable", error: null };
        }
        try {
            const options = modality === "image" ? imageOptions : textOptions;
            return { state: await languageModel.availability(options), error: null };
        } catch (error) {
            return { state: "error", error: errorInfo(error) };
        }
    }

    async function run(modality, prompt, imageValue = null) {
        const languageModel = api();
        if (!languageModel?.create) {
            return { ok: false, stage: "create", error: { name: "APIUnavailableError", message: "LanguageModel.create() is not exposed in this extension page." } };
        }

        const ready = await availability(modality);
        if (ready.state !== "available") {
            return { ok: false, stage: "availability", availability: ready.state, error: ready.error };
        }

        let session;
        let contextOverflow = false;
        let output = null;
        let failure = null;
        let cleanup = "not-created";
        let contextUsage = null;
        let contextWindow = null;
        try {
            const options = modality === "image" ? imageOptions : textOptions;
            session = await languageModel.create(options);
            session.addEventListener?.("contextoverflow", () => { contextOverflow = true; });
            if (modality === "image") {
                output = await session.prompt([{
                    role: "user",
                    content: [
                        { type: "text", value: prompt },
                        { type: "image", value: imageValue }
                    ]
                }]);
            } else {
                output = await session.prompt(prompt);
            }
            contextUsage = session.contextUsage ?? null;
            contextWindow = session.contextWindow ?? null;
        } catch (error) {
            failure = errorInfo(error);
        } finally {
            if (session) {
                try {
                    await session.destroy();
                    cleanup = "destroyed";
                } catch (error) {
                    cleanup = `destroy failed: ${error?.name || "Error"}: ${error?.message || error}`;
                }
            }
        }
        return {
            ok: !failure,
            stage: failure ? (failure.name === "QuotaExceededError" ? "inference-quota" : "inference") : "complete",
            output,
            error: failure,
            contextOverflow,
            contextUsage,
            contextWindow,
            cleanup
        };
    }

    globalThis.AsterickLanguageModel = Object.freeze({ availability, run, errorInfo });
})();
