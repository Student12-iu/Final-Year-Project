
/* ==========================================================
   ASTERICK — WHOLE-PAGE MULTIMODAL AI ANALYSIS
   ========================================================== */

"use strict";

const taskInput = document.getElementById("taskInput");
const analyzeButton = document.getElementById("analyzeButton");
const checkAiButton = document.getElementById("checkAiButton");

const statusElement = document.getElementById("status");
const resultSummary = document.getElementById("resultSummary");
const resultsContainer = document.getElementById("results");

const fontSizeSlider = document.getElementById("fontSizeSlider");
const fontSizeValue = document.getElementById("fontSizeValue");
const fontSelect = document.getElementById("fontSelect");

const focusToggle = document.getElementById("focusToggle");
const contrastToggle = document.getElementById("contrastToggle");
const clearHighlightButton =
    document.getElementById("clearHighlightButton");


/* ==========================================================
   SETTINGS
   ========================================================== */

const MAX_VISUAL_SNAPSHOTS = 1;
const MAX_TEXT_CANDIDATES = 30;
const MAX_VIEW_CANDIDATES = 8;

const SYSTEM_PROMPT = `
You are Asterick's semantic and visual webpage understanding
engine.

Asterick helps users understand complex webpages and reduces
cognitive overload.

Analyze both:
1. Structured candidate information from the entire page.
2. Screenshots captured at different scroll positions.

The screenshots may contain text rendered inside images,
promotional posters, banners, graphical buttons, and other
visual regions that do not expose their text in the DOM.

Rules:
- Understand the user's stated goal.
- Without a task, prioritize information central to the
  page's purpose.
- Never assume every heading is important.
- Never assume every large or colourful region is a
  distraction.
- A banner may contain an important exam deadline, notice,
  product detail, warning, or date.
- Ads and unrelated promotions may be distracting, but
  classify them using meaning and context.
- Use supplied candidate IDs to map relevant information
  back to actual DOM elements.
- If important text appears inside a bitmap/image and no
  DOM text represents it, select the ID of the corresponding
  image or visual-region candidate.
- For DOM text, evidence must be an exact short phrase
  copied from that candidate's text.
- For text rendered inside an image, evidence may contain
  the visually read phrase. The extension will outline the
  corresponding image or visual region if exact DOM text is
  unavailable.
- Never select body or a giant page container.
- Do not recommend deleting or hiding content.
- Return only IDs supplied in candidate lists.
- Scores must be between 0 and 100.
- Give short, concrete reasons.
`;

const TEXT_ONLY_SYSTEM_PROMPT = `
You analyze supplied webpage text for the user's task. Select only supplied
candidate IDs. For each selected item, quote exact text as evidence and give
a short reason. Never invent page content. Return concise structured output.
`;


const RESPONSE_SCHEMA = {
    type: "object",
    properties: {
        pageType: {
            type: "string"
        },
        taskUnderstanding: {
            type: "string"
        },
        importantBlocks: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    id: { type: "string" },
                    importance: { type: "number" },
                    relevance: { type: "number" },
                    distraction: { type: "number" },
                    evidence: { type: "string" },
                    reason: { type: "string" }
                },
                required: [
                    "id",
                    "importance",
                    "relevance",
                    "distraction",
                    "evidence",
                    "reason"
                ]
            }
        },
        distractingBlocks: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    id: { type: "string" },
                    distraction: { type: "number" },
                    reason: { type: "string" }
                },
                required: [
                    "id",
                    "distraction",
                    "reason"
                ]
            }
        }
    },
    required: [
        "pageType",
        "taskUnderstanding",
        "importantBlocks",
        "distractingBlocks"
    ]
};


const TEXT_INPUT = [
    { type: "text", languages: ["en"] }
];

const MULTIMODAL_INPUT = [
    { type: "text", languages: ["en"] },
    { type: "image" }
];

const TEXT_OUTPUT = [
    { type: "text", languages: ["en"] }
];


/* ==========================================================
   BASIC HELPERS
   ========================================================== */

function wait(ms) {
    return new Promise(resolve =>
        setTimeout(resolve, ms)
    );
}


function setStatus(message, kind = "") {
    statusElement.textContent = message;
    statusElement.className = "status";

    if (kind) {
        statusElement.classList.add(kind);
    }
}


function clampScore(value) {
    const n = Number(value);

    if (!Number.isFinite(n)) return 0;

    return Math.max(0, Math.min(100, n));
}


function isQuotaError(error) {
    return (
        error?.name === "QuotaExceededError" ||
        /context window|too many tokens|quota exceeded/i
            .test(error?.message || "")
    );
}


/* ==========================================================
   MODEL STATUS AND CREATION
   ========================================================== */

async function getModelAvailability() {
    if (
        typeof LanguageModel === "undefined" ||
        typeof LanguageModel.availability !== "function"
    ) {
        return {
            state: "unavailable",
            detail:
                "The LanguageModel API is not exposed in the popup."
        };
    }

    try {
        const multimodalState =
            await LanguageModel.availability({
                expectedInputs: MULTIMODAL_INPUT,
                expectedOutputs: TEXT_OUTPUT
            });

        if (multimodalState !== "unavailable") {
            return {
                state: multimodalState,
                detail: "text-and-image"
            };
        }
    } catch (error) {
        console.debug(
            "Asterick multimodal availability check:",
            error
        );
    }

    try {
        const textState =
            await LanguageModel.availability({
                expectedInputs: TEXT_INPUT,
                expectedOutputs: TEXT_OUTPUT
            });

        return {
            state: textState,
            detail: "text-only"
        };
    } catch (error) {
        return {
            state: "unavailable",
            detail: error.message || String(error)
        };
    }
}


async function createModelSession(useImages) {
    if (
        typeof LanguageModel === "undefined" ||
        typeof LanguageModel.create !== "function"
    ) {
        throw new Error(
            "Chrome does not expose the built-in LanguageModel API."
        );
    }

    const expectedInputs = useImages
        ? MULTIMODAL_INPUT
        : TEXT_INPUT;

    // Never let an analysis action initiate a model download. Create sessions
    // only for a modality Chrome already reports as ready on this origin.
    const availability = await LanguageModel.availability({
        expectedInputs,
        expectedOutputs: TEXT_OUTPUT
    });
    if (availability !== "available") {
        throw new Error(
            `Chrome Prompt API is not ready for ${useImages ? "text and image" : "text"} input (availability: ${availability}). No download was started.`
        );
    }

    return LanguageModel.create({
        expectedInputs,
        expectedOutputs: TEXT_OUTPUT,

        initialPrompts: [
            {
                role: "system",
                content: useImages ? SYSTEM_PROMPT : TEXT_ONLY_SYSTEM_PROMPT
            }
        ],

        topK: 2,
        temperature: 0.15
    });
}


async function checkModelStatus() {
    checkAiButton.disabled = true;

    setStatus("Checking the on-device AI model...");

    try {
        const result = await getModelAvailability();

        const messages = {
            available: [
                result.detail === "text-and-image"
                    ? "Gemini Nano is available for text and image analysis."
                    : "Gemini Nano is available for text analysis; image analysis may not be supported.",
                "success"
            ],

            downloadable: [
                "Chrome reports this Prompt API configuration as downloadable, not ready. Asterick will not start a download.",
                "warning"
            ],

            downloading: [
                "Chrome is downloading the model. Wait for it to finish.",
                "warning"
            ],

            unavailable: [
                "The built-in model is unavailable. Check Chrome's model status and extension console.",
                "error"
            ]
        };

        const message =
            messages[result.state] ||
            messages.unavailable;

        setStatus(
            message[0] +
            (
                result.detail &&
                result.detail !== "text-and-image" &&
                result.detail !== "text-only"
                    ? " Details: " + result.detail
                    : ""
            ),
            message[1]
        );
    } finally {
        checkAiButton.disabled = false;
    }
}


/* ==========================================================
   ACTIVE TAB AND CONTENT SCRIPT MESSAGING
   ========================================================== */

async function getActiveTab() {
    const tabs = await chrome.tabs.query({
        active: true,
        currentWindow: true
    });

    const tab = tabs[0];

    if (!tab || !tab.id) {
        throw new Error(
            "Unable to identify the active webpage."
        );
    }

    return tab;
}


async function sendPageMessage(tabId, message) {
    try {
        return await chrome.tabs.sendMessage(
            tabId,
            message
        );
    } catch (error) {
        throw new Error(
            "Asterick could not communicate with the webpage. " +
            "Refresh the page and try again. Chrome internal " +
            "pages and the Chrome Web Store cannot be analysed " +
            "by the ordinary page content script. " +
            "Details: " + error.message
        );
    }
}


/* ==========================================================
   SCREENSHOT COMPRESSION
   ========================================================== */

async function compressScreenshot(dataUrl) {
    const image = new Image();
    image.src = dataUrl;

    await image.decode();

    // Keep visual context small enough for Nano's multimodal context budget.
    const maxWidth = 640;
    const scale = Math.min(
        1,
        maxWidth / image.naturalWidth
    );

    const canvas = document.createElement("canvas");

    canvas.width = Math.max(
        1,
        Math.round(image.naturalWidth * scale)
    );

    canvas.height = Math.max(
        1,
        Math.round(image.naturalHeight * scale)
    );

    const context = canvas.getContext("2d");

    if (!context) {
        throw new Error(
            "Could not prepare a screenshot for visual analysis."
        );
    }

    context.drawImage(
        image,
        0,
        0,
        canvas.width,
        canvas.height
    );

    const blob = await new Promise(resolve => {
        canvas.toBlob(
            resolve,
            "image/jpeg",
            0.55
        );
    });

    if (!blob) {
        throw new Error(
            "Could not compress the page screenshot."
        );
    }

    return blob;
}


async function captureCurrentViewport(tab) {
    const dataUrl = await chrome.tabs.captureVisibleTab(
        tab.windowId,
        {
            format: "jpeg",
            quality: 60
        }
    );

    return compressScreenshot(dataUrl);
}


/* ==========================================================
   MULTI-POSITION PAGE CAPTURE
   ========================================================== */

function getScrollPositions(pageInfo) {
    const maximum = Math.max(
        0,
        Number(pageInfo.maxScroll || 0)
    );

    if (maximum <= 100) {
        return [0];
    }

    const proposed = [
        0,
        Math.round(maximum / 2),
        maximum
    ];

    return proposed.filter(
        (position, index) =>
            proposed.indexOf(position) === index
    );
}


async function capturePageVisuals(tab, pageInfo) {
    const snapshots = [];

    const positions = getScrollPositions(pageInfo)
        .slice(0, MAX_VISUAL_SNAPSHOTS);
    const originalScrollY = Number(pageInfo.scrollY || 0);

    let capturePrepared = false;

    try {
        await sendPageMessage(tab.id, {
            type: "ASTERICK_PREPARE_CAPTURE"
        });

        capturePrepared = true;

        for (let i = 0; i < positions.length; i++) {
            const top = positions[i];

            setStatus(
                `Inspecting page section ${i + 1} of ${positions.length}...`
            );

            await sendPageMessage(tab.id, {
                type: "ASTERICK_SCROLL_TO",
                top
            });

            /*
             * Let the page scroll and lazy-loaded images begin
             * rendering before obtaining the visual sample.
             */
            await wait(350);

            let visibleCandidates = [];

            try {
                const response = await sendPageMessage(
                    tab.id,
                    {
                        type: "ASTERICK_GET_VISIBLE_CANDIDATES"
                    }
                );

                if (
                    response?.success &&
                    Array.isArray(response.candidates)
                ) {
                    visibleCandidates = response.candidates;
                }
            } catch (error) {
                console.debug(
                    "Could not retrieve visible candidates:",
                    error
                );
            }

            let image = null;

            try {
                image = await captureCurrentViewport(tab);
            } catch (error) {
                console.warn(
                    "Screenshot capture failed:",
                    error
                );
            }

            snapshots.push({
                top,
                visibleCandidates,
                image
            });
        }
    } finally {
        try {
            await sendPageMessage(tab.id, {
                type: "ASTERICK_SCROLL_TO",
                top: originalScrollY
            });
        } catch (error) {
            console.debug(
                "Could not restore the original scroll position:",
                error
            );
        }

        if (capturePrepared) {
            try {
                await sendPageMessage(tab.id, {
                    type: "ASTERICK_RESTORE_CAPTURE"
                });
            } catch (error) {
                console.debug(
                    "Could not restore the floating widget:",
                    error
                );
            }
        }
    }

    return snapshots;
}


/* ==========================================================
   CANDIDATE MANAGEMENT
   ========================================================== */

function mergeCandidates(baseCandidates, snapshots) {
    const map = new Map();

    for (const item of baseCandidates) {
        map.set(item.id, item);
    }

    for (const snapshot of snapshots) {
        for (const item of snapshot.visibleCandidates) {
            if (!map.has(item.id)) {
                map.set(item.id, item);
            }
        }
    }

    return [...map.values()];
}


function candidateForPrompt(item) {
    return {
        id: item.id,
        type: item.type,
        text: String(item.text || "").slice(0, 230),
        context: String(item.context || "").slice(0, 100),
        href: String(item.href || "").slice(0, 180),
        alt: String(item.alt || "").slice(0, 120),
        ariaLabel: String(item.ariaLabel || "").slice(0, 100),
        layout: item.layout || {}
    };
}


/* ==========================================================
   AI PROMPT CONTENT
   ========================================================== */

function buildTextPrompt(page, candidates, task) {
    return `
Understand and prioritize this entire webpage.

USER'S TASK:
${task || "No explicit task; determine what information is generally important."}

PAGE METADATA:
${JSON.stringify(page)}

DOM CONTENT CANDIDATES:
${JSON.stringify(candidates.map(candidateForPrompt))}

Evaluate the candidate blocks and the screenshots supplied
alongside this message.

Identify genuinely important content and, separately,
possible distractions.

Prefer information relevant to the user's task. Use the
visual screenshots to recognize text and meaningful items
that are rendered inside images or banners.

For each important item, return its actual candidate ID.

For DOM text, return an exact short phrase in "evidence".
For content visible only in an image, quote the visually read
phrase and select the corresponding image/visual-region ID.

Do not return more than 12 important items or 10 distraction
items. Use only IDs present in the supplied candidate data.
`;
}


function buildMultimodalMessage(
    page,
    candidates,
    task,
    snapshots
) {
    const content = [
        {
            type: "text",
            value: buildTextPrompt(page, candidates, task)
        }
    ];

    let imageCount = 0;

    for (let index = 0; index < snapshots.length; index++) {
        const snapshot = snapshots[index];

        if (!snapshot.image) continue;

        imageCount++;

        content.push({
            type: "text",
            value:
                `VISUAL PAGE SAMPLE ${index + 1}. ` +
                `Scroll position: ${snapshot.top}. ` +
                `The following candidates are located within ` +
                `this screenshot. Positions use percentages ` +
                `of the screenshot's original webpage viewport. ` +
                `Use these IDs to map visible visual content: ` +
                JSON.stringify(
                    snapshot.visibleCandidates.map(candidateForPrompt)
                )
        });

        content.push({
            type: "image",
            value: snapshot.image
        });
    }

    return {
        content: [
            {
                role: "user",
                content
            }
        ],
        imageCount
    };
}


/* ==========================================================
   VALIDATE AI OUTPUT
   ========================================================== */

function validateAIResult(parsed, candidates) {
    const candidateIds = new Set(
        candidates.map(item => item.id)
    );

    const importantBlocks = (
        Array.isArray(parsed.importantBlocks)
            ? parsed.importantBlocks
            : []
    )
        .filter(item =>
            item &&
            typeof item.id === "string" &&
            candidateIds.has(item.id)
        )
        .map(item => ({
            id: item.id,
            importance: clampScore(item.importance),
            relevance: clampScore(item.relevance),
            distraction: clampScore(item.distraction),
            evidence: String(item.evidence || "").trim(),
            reason: String(item.reason || "").trim()
        }))
        .filter(item => item.evidence.length > 0);

    const distractingBlocks = (
        Array.isArray(parsed.distractingBlocks)
            ? parsed.distractingBlocks
            : []
    )
        .filter(item =>
            item &&
            typeof item.id === "string" &&
            candidateIds.has(item.id)
        )
        .map(item => ({
            id: item.id,
            distraction: clampScore(item.distraction),
            reason: String(item.reason || "").trim()
        }));

    return {
        pageType: String(parsed.pageType || "unknown"),
        taskUnderstanding: String(
            parsed.taskUnderstanding || ""
        ),
        importantBlocks,
        distractingBlocks
    };
}


/* ==========================================================
   COMPACT TEXT-ONLY RETRY
   ========================================================== */

async function runCompactTextAnalysis(
    page,
    candidates,
    task
) {
    const session = await createModelSession(false);

    try {
        const compactCandidates = candidates
            .slice(0, 8)
            .map(candidate => ({
                id: candidate.id,
                type: candidate.type,
                text: String(candidate.text || "").slice(0, 110),
                alt: String(candidate.alt || "").slice(0, 60),
                ariaLabel: String(candidate.ariaLabel || "").slice(0, 60)
            }));

        const prompt = `
Task: ${String(task || "Identify generally important information.").slice(0, 240)}
Page: ${JSON.stringify({ title: page.title, hostname: page.hostname })}
Candidates: ${JSON.stringify(compactCandidates)}
Return concise JSON using only supplied IDs. Include exact evidence text and
short reasons. Return at most 5 important blocks and 3 distractions.
`;

        const raw = await session.prompt(
            prompt,
            {
                responseConstraint: RESPONSE_SCHEMA,
                omitResponseConstraintInput: true
            }
        );

        return JSON.parse(raw);
    } finally {
        await session.destroy();
    }
}


/* ==========================================================
   RENDER RESULTS
   ========================================================== */

function renderResults(result, candidates, imageCount) {
    resultSummary.textContent = "";
    resultsContainer.replaceChildren();

    const candidateMap = new Map(
        candidates.map(candidate => [
            candidate.id,
            candidate
        ])
    );

    resultSummary.textContent =
        `${result.pageType} page · ` +
        `${result.importantBlocks.length} important items · ` +
        `${result.distractingBlocks.length} possible distractions`;

    for (const item of result.importantBlocks.slice(0, 10)) {
        const candidate = candidateMap.get(item.id);

        if (!candidate) continue;

        const wrapper = document.createElement("div");
        wrapper.className = "result-item";

        const title = document.createElement("div");
        title.className = "result-title";
        title.textContent =
            candidate.text.slice(0, 180);

        const reason = document.createElement("div");
        reason.className = "result-reason";
        reason.textContent =
            `${item.reason || "Ranked as important."} ` +
            `Importance: ${item.importance}/100; ` +
            `relevance: ${item.relevance}/100.`;

        wrapper.appendChild(title);
        wrapper.appendChild(reason);
        resultsContainer.appendChild(wrapper);
    }

    if (imageCount > 0) {
        const note = document.createElement("div");
        note.className = "result-item";
        note.textContent =
            `Visual AI analysis used ${imageCount} ` +
            `page screenshot sample(s).`;
        resultsContainer.appendChild(note);
    }
}


/* ==========================================================
   MAIN ANALYZE WORKFLOW
   ========================================================== */

async function analyzeAndHighlight() {
    analyzeButton.disabled = true;
    checkAiButton.disabled = true;

    resultSummary.textContent = "";
    resultsContainer.replaceChildren();

    const task = taskInput.value.trim();

    let session = null;

    try {
        /*
         * Initialize the multimodal session directly from
         * the user's button click.
         */
        let modelPromise;

        try {
            modelPromise = createModelSession(true);
        } catch (error) {
            modelPromise = Promise.reject(error);
        }

        const tab = await getActiveTab();

        setStatus("Extracting the entire page structure...");

        const extracted = await sendPageMessage(
            tab.id,
            {
                type: "ASTERICK_EXTRACT_PAGE",
                task
            }
        );

        if (
            !extracted?.success ||
            !Array.isArray(extracted.candidates)
        ) {
            throw new Error(
                extracted?.error ||
                "The page did not return candidate content blocks."
            );
        }

        const page = extracted.page || {};
        const pageInfo = await sendPageMessage(
            tab.id,
            {
                type: "ASTERICK_GET_PAGE_INFO"
            }
        );

        let snapshots = [];

        try {
            snapshots = await capturePageVisuals(
                tab,
                pageInfo?.success
                    ? pageInfo
                    : {
                        maxScroll: 0,
                        scrollY: 0
                    }
            );
        } catch (error) {
            console.warn(
                "Asterick visual capture was incomplete:",
                error
            );
        }

        const candidates = mergeCandidates(
            extracted.candidates,
            snapshots
        );

        if (!candidates.length) {
            throw new Error(
                "No usable content was found on this page."
            );
        }

        setStatus(
            `Collected ${candidates.length} page candidates ` +
            `and ${snapshots.length} visual sample(s). ` +
            "Preparing AI analysis..."
        );

        let raw;
        let imageCount = 0;
        let usedCompactRetry = false;

        try {
            session = await modelPromise;

            const message = buildMultimodalMessage(
                page,
                candidates,
                task,
                snapshots
            );

            imageCount = message.imageCount;

            raw = await session.prompt(
                message.content,
                {
                    responseConstraint: RESPONSE_SCHEMA,
                    omitResponseConstraintInput: true
                }
            );
        } catch (error) {
            console.warn(
                "Multimodal AI analysis failed:",
                error
            );

            if (!isQuotaError(error)) {
                /*
                 * If image input is unsupported by this session,
                 * retry using a text-only session.
                 */
                if (session) {
                    try {
                        await session.destroy();
                    } catch {}
                    session = null;
                }

                const compact = await runCompactTextAnalysis(
                    page,
                    candidates,
                    task
                );

                raw = JSON.stringify(compact);
                imageCount = 0;
                usedCompactRetry = true;
            } else {
                /*
                 * The image/text request exceeded the available
                 * context window. Retry with substantially less
                 * text and no screenshots.
                 */
                if (session) {
                    try {
                        await session.destroy();
                    } catch {}
                    session = null;
                }

                setStatus(
                    `The visual request exceeded the model's context window${error.requested != null || error.contextWindow != null ? ` (requested ${error.requested ?? "?"} tokens; ${error.contextWindow ?? "?"} available)` : ""}. Retrying with a smaller text-only request...`,
                    "warning"
                );

                const compact = await runCompactTextAnalysis(
                    page,
                    candidates,
                    task
                );

                raw = JSON.stringify(compact);
                imageCount = 0;
                usedCompactRetry = true;
            }
        }

        let parsed;

        try {
            parsed = JSON.parse(raw);
        } catch {
            throw new Error(
                "The model response was not valid structured JSON."
            );
        }

        const result = validateAIResult(
            parsed,
            candidates
        );

        console.log("ASTERICK WHOLE-PAGE AI ANALYSIS", {
            page,
            task,
            totalCandidates: extracted.totalCandidates,
            submittedCandidates: candidates.length,
            screenshotCount: snapshots.length,
            usedCompactRetry,
            result
        });

        if (!result.importantBlocks.length) {
            renderResults(
                result,
                candidates,
                imageCount
            );

            setStatus(
                "AI analysis ran, but returned no usable highlight candidates. Try a more specific task.",
                "warning"
            );

            return;
        }

        setStatus("Applying AI-selected highlights...");

        const applied = await sendPageMessage(
            tab.id,
            {
                type: "ASTERICK_APPLY_AI_RESULTS",
                importantBlocks: result.importantBlocks
            }
        );

        renderResults(
            result,
            candidates,
            imageCount
        );

        const methodMessage = usedCompactRetry
            ? " Visual analysis was skipped during the compact retry."
            : "";

        setStatus(
            `Analysis complete. ${applied?.highlighted || 0} ` +
            `highlight(s) applied; ${applied?.skipped || 0} ` +
            `candidate(s) skipped.${methodMessage}`,
            applied?.highlighted > 0 ? "success" : "warning"
        );
    } catch (error) {
        console.error(
            "Asterick analysis failed:",
            error
        );

        setStatus(
            error?.name === "QuotaExceededError"
                ? `Text retry also exceeded the model context window (requested ${error.requested ?? "unknown"} tokens; ${error.contextWindow ?? "unknown"} available). Try a shorter task or a page with fewer visible items.`
                : (error.message || "Analysis failed. Check the console."),
            "error"
        );
    } finally {
        if (session) {
            try {
                await session.destroy();
            } catch {}
        }

        analyzeButton.disabled = false;
        checkAiButton.disabled = false;
    }
}


/* ==========================================================
   ACCESSIBILITY CONTROLS
   ========================================================== */

async function sendControlMessage(message) {
    try {
        const tab = await getActiveTab();

        await sendPageMessage(
            tab.id,
            message
        );
    } catch (error) {
        setStatus(
            error.message || "Could not update the page.",
            "error"
        );
    }
}


fontSizeSlider.addEventListener("input", () => {
    const value = Number(fontSizeSlider.value);

    fontSizeValue.textContent = value + "%";

    sendControlMessage({
        type: "FONT_SIZE",
        value
    });
});


fontSelect.addEventListener("change", () => {
    sendControlMessage({
        type: "FONT",
        value: fontSelect.value
    });
});


focusToggle.addEventListener("change", () => {
    sendControlMessage({
        type: "FOCUS",
        value: focusToggle.checked
    });
});


contrastToggle.addEventListener("change", () => {
    sendControlMessage({
        type: "HIGH_CONTRAST",
        value: contrastToggle.checked
    });
});


clearHighlightButton.addEventListener("click", async () => {
    try {
        const tab = await getActiveTab();

        await sendPageMessage(
            tab.id,
            {
                type: "ASTERICK_CLEAR_AI_HIGHLIGHTS"
            }
        );

        setStatus("Smart Highlights cleared.", "success");
        resultSummary.textContent = "";
        resultsContainer.replaceChildren();
    } catch (error) {
        setStatus(error.message, "error");
    }
});


/* ==========================================================
   EVENTS AND INITIAL STATE
   ========================================================== */

analyzeButton.addEventListener(
    "click",
    analyzeAndHighlight
);

checkAiButton.addEventListener(
    "click",
    checkModelStatus
);

fontSizeValue.textContent =
    fontSizeSlider.value + "%";

checkModelStatus();
