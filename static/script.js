
"use strict";

/*
=========================================================
GCMS VOC EXTRACTOR
UTAK REVIEW WORKFLOW
=========================================================
*/

console.log("GCMS VOC Extractor script loaded.");
console.log("Frontend version: UTAK-VOC-BAR-CHART-20261209");


/* =======================================================
   PREVENT DUPLICATE INITIALIZATION
======================================================= */

if (window.GCMS_VOC_EXTRACTOR_INITIALIZED) {
    console.warn("GCMS VOC Extractor is already initialized.");
} else {
    window.GCMS_VOC_EXTRACTOR_INITIALIZED = true;

    /* ===================================================
       DOM ELEMENTS
    =================================================== */

    const folderInput = document.getElementById("folderInput");
    const folderName = document.getElementById("folderName");
    const fileCount = document.getElementById("fileCount");
    const fileList = document.getElementById("fileList");
    const processBtn = document.getElementById("processBtn");

    const classificationCard =
        document.getElementById("classificationCard");

    const classificationBody =
        document.getElementById("classificationBody");

    const classificationCount =
        document.getElementById("classificationCount");

    const generateDatasetBtn =
        document.getElementById("generateDatasetBtn");

    const rawExportBtn =
        document.getElementById("rawExportBtn");

    const log = document.getElementById("log");

    const statusBadge =
        document.getElementById("statusBadge");

    const statusText =
        document.getElementById("statusText");

    const utakVisualizationCard =
        document.getElementById("utakVisualizationCard");

    const utakSampleSelect =
        document.getElementById("utakSampleSelect");

    const utakVocChart =
        document.getElementById("utakVocChart");

    const utakChartPlaceholder =
        document.getElementById("utakChartPlaceholder");


    /* =======================================================
       STATE
    ======================================================= */

    let selectedFiles = [];
    let sampleNames = [];
    let areaData = [];

    let classifications = {};
    let sampleRoles = {};
    let utakReviews = {};

    let isProcessing = false;
    let isGenerating = false;


    /* =======================================================
       VALIDATE REQUIRED ELEMENTS
    ======================================================= */

    if (!folderInput) {
        console.error("GCMS ERROR: folderInput was not found.");
    }

    if (!processBtn) {
        console.error("GCMS ERROR: processBtn was not found.");
    }

    if (!classificationBody) {
        console.error(
            "GCMS WARNING: classificationBody was not found."
        );
    }

    if (!generateDatasetBtn) {
        console.error(
            "GCMS WARNING: generateDatasetBtn was not found."
        );
    }


    /* =======================================================
       HTML ESCAPING
    ======================================================= */

    function escapeHtml(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }


    /* =======================================================
       FILE SIZE FORMATTING
    ======================================================= */

    function formatBytes(bytes) {
        if (!bytes) {
            return "0 Bytes";
        }

        const units = ["Bytes", "KB", "MB", "GB"];

        const index = Math.min(
            Math.floor(Math.log(bytes) / Math.log(1024)),
            units.length - 1
        );

        return (
            parseFloat(
                (bytes / Math.pow(1024, index)).toFixed(2)
            ) +
            " " +
            units[index]
        );
    }


    /* =======================================================
       WORKFLOW PROGRESS
    ======================================================= */

    function setWorkflowState(step) {
        for (let i = 1; i <= 4; i++) {
            const element = document.getElementById(
                `workflowStep${i}`
            );

            if (!element) {
                continue;
            }

            element.classList.remove("active", "completed");

            if (i < step) {
                element.classList.add("completed");
            } else if (i === step) {
                element.classList.add("active");
            }
        }
    }


    /* =======================================================
       STATUS BADGE
    ======================================================= */

    function setStatus(text, state = "idle") {
        if (statusText) {
            statusText.textContent = text;
        }

        if (statusBadge) {
            statusBadge.className = `status-badge ${state}`;
        }
    }


    /* =======================================================
       PROCESS BUTTON
    ======================================================= */

    function setProcessButton(disabled, text) {
        if (!processBtn) {
            return;
        }

        processBtn.disabled = disabled;

        const textElement = processBtn.querySelector(
            ".process-button-text"
        );

        if (textElement) {
            textElement.textContent = text;
        } else {
            processBtn.textContent = text;
        }
    }


    /* =======================================================
       GENERATE BUTTON
    ======================================================= */

    function setGenerateButton(disabled, text) {
        if (!generateDatasetBtn) {
            return;
        }

        generateDatasetBtn.disabled = disabled;

        let textElement = generateDatasetBtn.querySelector(
            ".generate-button-text"
        );

        if (!textElement) {
            const iconElement = generateDatasetBtn.querySelector("span");

            textElement = document.createElement("span");
            textElement.className = "generate-button-text";

            if (iconElement) {
                iconElement.insertAdjacentElement("afterend", textElement);
            } else {
                generateDatasetBtn.appendChild(textElement);
            }

            Array.from(generateDatasetBtn.childNodes).forEach(node => {
                if (
                    node.nodeType === Node.TEXT_NODE &&
                    node.textContent.trim()
                ) {
                    node.remove();
                }
            });
        }

        textElement.textContent = text;
    }


    /* =======================================================
       RAW EXPORT BUTTON
    ======================================================= */

    function setRawExportButton(disabled, text) {
        if (!rawExportBtn) {
            return;
        }

        rawExportBtn.disabled = disabled;
        rawExportBtn.innerHTML = `<span>↓</span>${escapeHtml(text)}`;
    }


    /* =======================================================
       PROCESSING LOG
    ======================================================= */

    function clearLog() {
        if (log) {
            log.innerHTML = "";
        }
    }


    function addLog(message, type = "normal") {
        if (!log) {
            return;
        }

        const entry = document.createElement("div");

        entry.className = `log-entry ${type}`;

        const time = new Date().toLocaleTimeString();

        const timeElement = document.createElement("span");
        timeElement.className = "log-time";
        timeElement.textContent = time;

        const messageElement = document.createElement("span");
        messageElement.className = "log-message";
        messageElement.textContent = message;

        entry.appendChild(timeElement);
        entry.appendChild(messageElement);

        log.appendChild(entry);
        log.scrollTop = log.scrollHeight;
    }


    /* =======================================================
       FOLDER STATUS
    ======================================================= */

    function updateFolderStatus(name, selected) {
        if (!folderName) {
            return;
        }

        const text = folderName.querySelector(
            ".folder-status-text"
        );

        const dot = folderName.querySelector(
            ".folder-status-dot"
        );

        if (text) {
            text.textContent = selected
                ? name
                : "No folder selected";
        }

        if (dot) {
            dot.classList.toggle("active", selected);
        }

        folderName.classList.toggle("selected", selected);
    }


    /* =======================================================
       RENDER SELECTED FILES
    ======================================================= */

    function renderFileList(files) {
        if (!fileList) {
            return;
        }

        if (!files.length) {
            fileList.innerHTML = `
                <div class="empty-files">
                    <div class="empty-files-icon">—</div>
                    <div>No files selected yet.</div>
                </div>
            `;

            return;
        }

        fileList.innerHTML = "";

        files.forEach(file => {
            const row = document.createElement("div");
            row.className = "file-row";

            const type = document.createElement("div");
            type.className = "file-type";
            type.textContent = "XLSX";

            const info = document.createElement("div");
            info.className = "file-info";

            const name = document.createElement("div");
            name.className = "file-name";
            name.textContent = file.name;

            const size = document.createElement("div");
            size.className = "file-size";
            size.textContent = formatBytes(file.size);

            info.appendChild(name);
            info.appendChild(size);

            row.appendChild(type);
            row.appendChild(info);

            fileList.appendChild(row);
        });
    }


    /* =======================================================
       RESET SAMPLE STATE

       IMPORTANT FIX:
       Restore the hidden class when resetting.
    ======================================================= */

    function resetSampleState() {
        sampleNames = [];
        areaData = [];

        classifications = {};
        sampleRoles = {};
        utakReviews = {};

        if (classificationCard) {
            classificationCard.classList.add("hidden");
            classificationCard.style.display = "";
        }

        setRawExportButton(true, "Download Raw Extraction");

        if (classificationBody) {
            classificationBody.innerHTML = "";
        }

        resetUtakVisualization();

        if (classificationCount) {
            classificationCount.textContent =
                "0 / 0 clinical samples classified";
        }

        setGenerateButton(
            true,
            "Generate Master Dataset"
        );
    }


    /* =======================================================
       FOLDER SELECTION
    ======================================================= */

    if (folderInput) {
        folderInput.addEventListener("change", function () {
            const allFiles = Array.from(
                folderInput.files || []
            );

            selectedFiles = allFiles.filter(file =>
                file.name.toLowerCase().endsWith(".xlsx")
            );

            const invalidFiles = allFiles.filter(file =>
                !file.name.toLowerCase().endsWith(".xlsx")
            );

            let detectedFolderName = "Selected folder";

            if (
                selectedFiles.length > 0 &&
                selectedFiles[0].webkitRelativePath
            ) {
                const parts =
                    selectedFiles[0].webkitRelativePath.split("/");

                if (parts.length > 1) {
                    detectedFolderName = parts[0];
                }
            }

            updateFolderStatus(
                detectedFolderName,
                selectedFiles.length > 0
            );

            if (fileCount) {
                fileCount.textContent =
                    `${selectedFiles.length} ${
                        selectedFiles.length === 1
                            ? "file"
                            : "files"
                    }`;
            }

            renderFileList(selectedFiles);
            clearLog();
            resetSampleState();

            if (selectedFiles.length === 0) {
                addLog(
                    "No .xlsx GCMS files were found.",
                    "warning"
                );

                setProcessButton(
                    true,
                    "Process Samples"
                );

                setStatus("Waiting", "idle");
                setWorkflowState(1);

                return;
            }

            addLog(
                `${selectedFiles.length} valid GCMS Excel ${
                    selectedFiles.length === 1
                        ? "file"
                        : "files"
                } detected.`,
                "success"
            );

            if (invalidFiles.length > 0) {
                addLog(
                    `${invalidFiles.length} unsupported file(s) ignored. Only .xlsx files are processed.`,
                    "warning"
                );
            }

            addLog("Ready to extract reference VOCs.");

            setProcessButton(
                false,
                "Process Samples"
            );

            setStatus("Ready", "ready");
            setWorkflowState(1);
        });
    }


    /* =======================================================
       PROCESS BUTTON EVENT
    ======================================================= */

    if (processBtn) {
        processBtn.addEventListener(
            "click",
            processSamples
        );
    }


    /* =======================================================
       PROCESS GCMS SAMPLES
    ======================================================= */

    async function processSamples() {
        if (isProcessing) {
            return;
        }

        if (selectedFiles.length === 0) {
            addLog(
                "Please select a folder containing .xlsx files.",
                "warning"
            );

            return;
        }

        isProcessing = true;

        setProcessButton(true, "Extracting...");

        setGenerateButton(
            true,
            "Generate Master Dataset"
        );

        setStatus("Processing", "processing");
        setWorkflowState(2);

        clearLog();
        resetSampleState();

        addLog(
            `Starting VOC extraction for ${selectedFiles.length} sample(s)...`
        );

        addLog("Uploading GCMS chromatogram data...");

        try {
            const formData = new FormData();

            selectedFiles.forEach(file => {
                formData.append(
                    "files",
                    file,
                    file.name
                );
            });

            addLog("Running GCMS VOC extraction...");

            const response = await fetch(
                `/process?_gcms_version=20261017`,
                {
                    method: "POST",
                    body: formData,
                    cache: "no-store"
                }
            );

            const contentType =
                response.headers.get("content-type") || "";

            if (
                contentType.includes("spreadsheet") ||
                contentType.includes(
                    "application/vnd.openxmlformats"
                ) ||
                contentType.includes("application/octet-stream")
            ) {
                throw new Error(
                    "The server returned an Excel file instead of JSON. Confirm that the updated app.py is running."
                );
            }

            let result;

            try {
                result = await response.json();
            } catch (error) {
                throw new Error(
                    "The server returned an unexpected response instead of JSON."
                );
            }

            if (!response.ok) {
                throw new Error(
                    result.error ||
                    result.message ||
                    "VOC extraction failed."
                );
            }

            if (!Array.isArray(result.sample_names)) {
                throw new Error(
                    "The server did not return sample names."
                );
            }

            if (!Array.isArray(result.area_data)) {
                throw new Error(
                    "The server did not return extracted area data."
                );
            }

            sampleNames = result.sample_names;
            areaData = result.area_data;

            resetUtakVisualization();

            if (sampleNames.length === 0) {
                throw new Error(
                    "No sample names were returned."
                );
            }

            addLog(
                "VOC extraction completed successfully.",
                "success"
            );

            addLog(
                `${sampleNames.length} sample(s) ready for review.`,
                "success"
            );

            setRawExportButton(false, "Download Raw Extraction");

            renderClassificationTable(sampleNames);

            /*
             * CRITICAL FIX:
             * Remove the CSS hidden class.
             * Changing style.display alone cannot override
             * .hidden { display: none !important; }.
             */
            if (classificationCard) {
                classificationCard.classList.remove("hidden");
                classificationCard.style.display = "";
            }

            updateClassificationProgress();

            setWorkflowState(3);

            setStatus(
                "Sample review required",
                "warning"
            );

            setProcessButton(
                true,
                "Extraction Complete"
            );

            addLog(
                "Review each sample's role before generating the workbook."
            );

            addLog(
                "UTAK selection and acceptance are manual decisions."
            );

            setTimeout(() => {
                if (classificationCard) {
                    classificationCard.scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });
                }
            }, 200);

        } catch (error) {
            console.error(
                "GCMS processing error:",
                error
            );

            addLog(
                error.message ||
                "An unexpected error occurred.",
                "error"
            );

            setStatus(
                "Extraction failed",
                "error"
            );

            setWorkflowState(2);

            setProcessButton(
                false,
                "Try Again"
            );

        } finally {
            isProcessing = false;
        }
    }
        /* =======================================================
       RENDER SAMPLE REVIEW TABLE
    ======================================================= */

    function renderClassificationTable(samples) {
        if (!classificationBody) {
            return;
        }

        classificationBody.innerHTML = "";

        classifications = {};
        sampleRoles = {};
        utakReviews = {};

        samples.forEach((sample, index) => {
            classifications[sample] = "";

            // Do not automatically assume any sample is UTAK.
            sampleRoles[sample] = "Clinical Sample";

            utakReviews[sample] = {
                status: "Pending Review",
                notes: ""
            };

            const row = document.createElement("tr");
            row.dataset.sample = sample;

            row.innerHTML = `
                <td class="classification-index">
                    ${String(index + 1).padStart(2, "0")}
                </td>

                <td class="classification-sample">
                    <div class="sample-name">
                        ${escapeHtml(sample)}
                    </div>

                    <div class="sample-role-wrapper">
                        <label class="sample-role-label">
                            Sample Role
                        </label>

                        <select
                            class="sample-role-select"
                            data-sample="${escapeHtml(sample)}"
                        >
                            <option value="Clinical Sample">
                                Clinical Sample
                            </option>

                            <option value="UTAK / External Standard">
                                UTAK / External Standard
                            </option>

                            <option value="Exclude from Clinical Dataset">
                                Exclude from Clinical Dataset
                            </option>
                        </select>
                    </div>

                    <div class="utak-review-panel hidden">
                        <div class="utak-review-title">
                            UTAK Review
                        </div>

                        <div class="utak-review-description">
                            Review this standard manually. The application
                            will not automatically accept or reject it.
                        </div>

                        <label class="utak-status-label">
                            Review Status
                        </label>

                        <select
                            class="utak-status-select"
                            data-sample="${escapeHtml(sample)}"
                        >
                            <option value="Pending Review">
                                Pending Review
                            </option>

                            <option value="Accepted">
                                Accepted
                            </option>

                            <option value="Excluded">
                                Excluded
                            </option>
                        </select>

                        <label class="utak-notes-label">
                            Review Notes
                        </label>

                        <textarea
                            class="utak-notes-input"
                            data-sample="${escapeHtml(sample)}"
                            rows="3"
                            maxlength="1000"
                            placeholder="Record the reason for your review decision..."
                                                    ></textarea>

                        <small>
                            Raw extracted peak areas are not changed by this review.
                        </small>
                    </div>
                </td>

                <td class="classification-control">
                    <select
                        class="classification-select"
                        data-sample="${escapeHtml(sample)}"
                    >
                        <option value="">
                            Select classification...
                        </option>

                        <option value="Healthy">
                            Healthy
                        </option>

                        <option value="Grade 1">
                            Grade 1
                        </option>

                        <option value="Grade 2">
                            Grade 2
                        </option>

                        <option value="Grade 3">
                            Grade 3
                        </option>

                        <option value="Grade 4">
                            Grade 4
                        </option>

                        <option value="Grade 5">
                            Grade 5
                        </option>
                    </select>

                    <div class="sample-classification-help">
                        Required for clinical samples only.
                    </div>
                </td>
            `;

            const roleSelect = row.querySelector(
                ".sample-role-select"
            );

            const classificationSelect = row.querySelector(
                ".classification-select"
            );

            const reviewPanel = row.querySelector(
                ".utak-review-panel"
            );

            const reviewStatusSelect = row.querySelector(
                ".utak-status-select"
            );

            const reviewNotesInput = row.querySelector(
                ".utak-notes-input"
            );

            roleSelect.addEventListener("change", event => {
                handleSampleRoleChange(
                    sample,
                    event.target.value,
                    row,
                    reviewPanel,
                    classificationSelect
                );
            });

            classificationSelect.addEventListener(
                "change",
                event => {
                    classifications[sample] = event.target.value;
                    updateClassificationProgress();
                }
            );

            reviewStatusSelect.addEventListener(
                "change",
                event => {
                    utakReviews[sample].status = event.target.value;
                    updateClassificationProgress();
                }
            );

            reviewNotesInput.addEventListener(
                "input",
                event => {
                    utakReviews[sample].notes = event.target.value;
                }
            );

            classificationBody.appendChild(row);
        });

        updateClassificationProgress();
        updateUtakSampleOptions();
    }


    /* =======================================================
       HANDLE SAMPLE ROLE CHANGES
    ======================================================= */

    function handleSampleRoleChange(
        sample,
        role,
        row,
        reviewPanel,
        classificationSelect
    ) {
        sampleRoles[sample] = role;

        const helpText = row.querySelector(
            ".sample-classification-help"
        );

        if (role === "UTAK / External Standard") {
            reviewPanel.classList.remove("hidden");

            classificationSelect.value = "";
            classificationSelect.disabled = true;

            classifications[sample] = "";

            if (helpText) {
                helpText.textContent =
                    "UTAK samples are not included in clinical class sheets.";
            }

            addLog(
                `${sample} marked as UTAK / External Standard. Review it manually.`
            );

        } else if (role === "Exclude from Clinical Dataset") {
            reviewPanel.classList.add("hidden");

            classificationSelect.value = "";
            classificationSelect.disabled = true;

            classifications[sample] = "";

            if (helpText) {
                helpText.textContent =
                    "This sample remains in Raw_Areas but is excluded from clinical class sheets.";
            }

            addLog(
                `${sample} excluded from the clinical dataset.`
            );

        } else {
            reviewPanel.classList.add("hidden");

            classificationSelect.disabled = false;

            if (helpText) {
                helpText.textContent =
                    "Required for clinical samples only.";
            }

            addLog(
                `${sample} marked as a Clinical Sample.`
            );
        }

        updateClassificationProgress();
        updateUtakSampleOptions();
    }


    /* =======================================================
       UTAK VOC BAR-CHART VISUALIZATION
    ======================================================= */

    function resetUtakVisualization() {
        if (utakVisualizationCard) {
            utakVisualizationCard.classList.add("hidden");
        }

        if (utakSampleSelect) {
            utakSampleSelect.innerHTML =
                '<option value="">Select an external-standard sample...</option>';
            utakSampleSelect.disabled = true;
        }

        if (utakVocChart) {
            utakVocChart.innerHTML = "";
        }

        if (utakChartPlaceholder) {
            utakChartPlaceholder.style.display = "flex";
            utakChartPlaceholder.textContent =
                "Select a UTAK / External Standard sample to view its VOC peak area bar plot.";
        }
    }


    function updateUtakSampleOptions() {
        if (!utakSampleSelect || !utakVisualizationCard) {
            return;
        }

        const previousSelection = utakSampleSelect.value;
        const utakSamples = sampleNames.filter(
            sample => sampleRoles[sample] === "UTAK / External Standard"
        );

        utakSampleSelect.innerHTML =
            '<option value="">Select an external-standard sample...</option>';

        utakSamples.forEach(sample => {
            const option = document.createElement("option");
            option.value = sample;
            option.textContent = sample;
            utakSampleSelect.appendChild(option);
        });

        if (utakSamples.length === 0) {
            utakVisualizationCard.classList.add("hidden");
            utakSampleSelect.disabled = true;
            utakSampleSelect.value = "";
            if (utakVocChart) utakVocChart.innerHTML = "";
            if (utakChartPlaceholder) {
                utakChartPlaceholder.style.display = "flex";
                utakChartPlaceholder.textContent =
                    "Mark a sample as UTAK / External Standard in the review table to display its VOC peak areas here.";
            }
            return;
        }

        utakVisualizationCard.classList.remove("hidden");
        utakSampleSelect.disabled = false;

        if (utakSamples.includes(previousSelection)) {
            utakSampleSelect.value = previousSelection;
        } else {
            utakSampleSelect.value = utakSamples[0];
        }

        renderUtakVocChart(utakSampleSelect.value);
    }


    function renderUtakVocChart(sample) {
        if (!utakVocChart || !utakChartPlaceholder || !sample) {
            return;
        }

        const firstRow = areaData.find(
            row => row && typeof row === "object"
        );

        if (!firstRow) {
            utakVocChart.innerHTML = "";
            utakChartPlaceholder.style.display = "flex";
            utakChartPlaceholder.textContent =
                "No extracted VOC area data is available for this sample.";
            return;
        }

        // extractor.py creates one row per VOC and names this column "VOC".
        // Never guess the VOC label from the first object property: that can
        // accidentally display a numeric peak-area column on the X-axis.
        const vocNameKey = Object.keys(firstRow).find(
            key => key.trim().toLowerCase() === "voc"
        );

        if (!vocNameKey) {
            utakVocChart.innerHTML = "";
            utakChartPlaceholder.style.display = "flex";
            utakChartPlaceholder.textContent =
                'The extracted data does not contain the required "VOC" column.';
            return;
        }

        if (!Object.prototype.hasOwnProperty.call(firstRow, sample)) {
            utakVocChart.innerHTML = "";
            utakChartPlaceholder.style.display = "flex";
            utakChartPlaceholder.textContent =
                "No peak-area column was found for the selected UTAK sample.";
            return;
        }

        const points = areaData.map(row => {
            const raw = row ? row[sample] : null;
            const numeric = raw === null || raw === undefined || raw === ""
                ? 0
                : Number(raw);
            const value = Number.isFinite(numeric) ? numeric : 0;

            return {
                name: String(row?.[vocNameKey] ?? "Unnamed VOC"),
                value,
                detected: value > 0
            };
        });

        if (points.length === 0) {
            utakVocChart.innerHTML = "";
            utakChartPlaceholder.style.display = "flex";
            utakChartPlaceholder.textContent =
                "No VOC rows were returned by the extractor.";
            return;
        }

                const maxValue = Math.max(...points.map(point => point.value), 0);

        // Linear scale with rounded axis intervals.
        const rawStep = maxValue > 0 ? maxValue / 4 : 1;
        const magnitude = rawStep > 0
            ? Math.pow(10, Math.floor(Math.log10(rawStep)))
            : 1;
        const niceStep = Math.max(
            1,
            Math.ceil(rawStep / magnitude) * magnitude
        );
        const safeMax = niceStep * 4;

        const chartWidth = Math.max(1180, points.length * 86 + 120);
        const chartHeight = 500;
        const margin = { top: 42, right: 34, bottom: 185, left: 92 };

        const plotWidth = chartWidth - margin.left - margin.right;
        const plotHeight = chartHeight - margin.top - margin.bottom;
        const slotWidth = plotWidth / points.length;
        const barWidth = Math.min(44, slotWidth * 0.58);

        const formatArea = value => Number(value).toLocaleString(
            undefined,
            { maximumFractionDigits: 0 }
        );

        const formatAxis = value => {
            if (value >= 1000000000) {
                return `${(value / 1000000000).toFixed(1).replace(/\.0$/, "")}B`;
            }
            if (value >= 1000000) {
                return `${(value / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
            }
            if (value >= 1000) {
                return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}K`;
            }
            return formatArea(value);
        };

        let svg = `<svg xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label="VOC peak areas for ${escapeHtml(sample)}"
            width="${chartWidth}"
            height="${chartHeight}"
            viewBox="0 0 ${chartWidth} ${chartHeight}">`;

        svg += `<defs>
            <linearGradient id="vocBarGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#60a5fa"/>
                <stop offset="100%" stop-color="#2563eb"/>
            </linearGradient>
        </defs>`;

        svg += `<text
            x="${margin.left}"
            y="20"
            font-size="12"
            font-weight="700"
            fill="#1e293b">Peak area</text>`;

        // Y-axis and gridlines.
        for (let tick = 0; tick <= 4; tick++) {
            const value = safeMax * tick / 4;
            const y = margin.top + plotHeight -
                (value / safeMax) * plotHeight;

            svg += `<line
                x1="${margin.left}"
                y1="${y}"
                x2="${chartWidth - margin.right}"
                y2="${y}"
                stroke="#e2e8f0"
                stroke-width="1"/>`;

            svg += `<text
                x="${margin.left - 12}"
                y="${y + 4}"
                text-anchor="end"
                font-size="11"
                fill="#64748b">${escapeHtml(formatAxis(value))}</text>`;
        }

        // One bar for every VOC, including VOCs with no detected peak.
        points.forEach((point, index) => {
            const centerX = margin.left + slotWidth * (index + 0.5);

            const barHeight = point.detected
                ? (point.value / safeMax) * plotHeight
                : 0;

            const barY = margin.top + plotHeight - barHeight;
            const x = centerX - barWidth / 2;

            if (point.detected) {
                svg += `<rect
                    x="${x}"
                    y="${barY}"
                    width="${barWidth}"
                    height="${Math.max(barHeight, 1)}"
                    rx="5"
                    fill="url(#vocBarGradient)">
                    <title>${escapeHtml(point.name)}: ${escapeHtml(formatArea(point.value))}</title>
                </rect>`;

                svg += `<text
                    x="${centerX}"
                    y="${Math.max(margin.top + 14, barY - 9)}"
                    text-anchor="middle"
                    font-size="10"
                    font-weight="700"
                    fill="#334155">${escapeHtml(formatArea(point.value))}</text>`;
            } else {
                svg += `<circle
                    cx="${centerX}"
                    cy="${margin.top + plotHeight - 5}"
                    r="4.5"
                    fill="#d97706">
                    <title>${escapeHtml(point.name)}: No peak detected</title>
                </circle>`;

                svg += `<text
                    x="${centerX}"
                    y="${margin.top + plotHeight - 17}"
                    text-anchor="middle"
                    font-size="10"
                    font-weight="600"
                    fill="#b45309">No peak</text>`;
            }

            const labelY = margin.top + plotHeight + 20;

            svg += `<text
                x="${centerX}"
                y="${labelY}"
                transform="rotate(52 ${centerX} ${labelY})"
                text-anchor="start"
                font-size="11"
                font-weight="500"
                fill="#334155">
                <title>${escapeHtml(point.name)}</title>
                ${escapeHtml(point.name)}
            </text>`;
        });

        // X-axis baseline.
        svg += `<line
            x1="${margin.left}"
            y1="${margin.top + plotHeight}"
            x2="${chartWidth - margin.right}"
            y2="${margin.top + plotHeight}"
            stroke="#94a3b8"
            stroke-width="1.2"/>`;

        svg += "</svg>";

        utakVocChart.innerHTML = svg;
        utakVocChart.style.minWidth = `${chartWidth}px`;
        utakChartPlaceholder.style.display = "none";
    }


    if (utakSampleSelect) {
        utakSampleSelect.addEventListener("change", () => {
            renderUtakVocChart(utakSampleSelect.value);
        });
    }


    /* =======================================================
       CLASSIFICATION PROGRESS
    ======================================================= */

    function updateClassificationProgress() {
        const total = sampleNames.length;

        const clinicalSamples = sampleNames.filter(
            sample =>
                (sampleRoles[sample] || "Clinical Sample") ===
                "Clinical Sample"
        );

        const classifiedClinicalSamples = clinicalSamples.filter(
            sample => Boolean(classifications[sample])
        );

        const remaining =
            clinicalSamples.length -
            classifiedClinicalSamples.length;

        const nonClinicalCount =
            total - clinicalSamples.length;

        if (classificationCount) {
            classificationCount.textContent =
                `${classifiedClinicalSamples.length} / ` +
                `${clinicalSamples.length} clinical samples classified`;
        }

        const allClinicalClassified =
            total > 0 && remaining === 0;

        setGenerateButton(
            !allClinicalClassified || isGenerating,
            allClinicalClassified
                ? "Generate Master Dataset"
                : `${remaining} clinical sample${
                    remaining === 1 ? "" : "s"
                } remaining`
        );

        if (allClinicalClassified) {
            setStatus(
                "Ready to generate",
                "ready"
            );

            setWorkflowState(4);

        } else if (clinicalSamples.length > 0) {
            setStatus(
                "Sample review in progress",
                "processing"
            );

            setWorkflowState(3);
        } else if (total > 0 && nonClinicalCount === total) {
            setStatus(
                "Ready to generate",
                "ready"
            );

            setWorkflowState(4);

            setGenerateButton(
                !isGenerating,
                "Generate Master Dataset"
            );
        }
    }


    /* =======================================================
       RAW EXTRACTION DOWNLOAD
    ======================================================= */

    if (rawExportBtn) {
        rawExportBtn.addEventListener("click", downloadRawExtraction);
    }

    async function downloadRawExtraction() {
        if (rawExportBtn.disabled) {
            return;
        }

        setRawExportButton(true, "Preparing Raw Extraction...");
        addLog("Preparing the raw VOC peak-area workbook...");

        try {
            const response = await fetch("/export_raw", {
                method: "GET",
                cache: "no-store"
            });

            const contentType = response.headers.get("content-type") || "";

            if (!response.ok || contentType.includes("application/json")) {
                let message = "Could not download the raw extraction workbook.";

                try {
                    const result = await response.json();
                    message = result.error || result.message || message;
                } catch (error) {
                    // Keep the fallback message if the response is not JSON.
                }

                throw new Error(message);
            }

            const workbookBlob = await response.blob();
            const downloadUrl = window.URL.createObjectURL(workbookBlob);
            const downloadLink = document.createElement("a");

            downloadLink.href = downloadUrl;
            downloadLink.download = "GCMS_Raw_Extraction.xlsx";
            document.body.appendChild(downloadLink);
            downloadLink.click();
            downloadLink.remove();
            window.URL.revokeObjectURL(downloadUrl);

            addLog(
                "Raw extraction workbook downloaded. Peak areas were exported without clinical classification or UTAK correction.",
                "success"
            );
        } catch (error) {
            console.error("Raw extraction download error:", error);
            addLog(error.message || "Raw extraction download failed.", "error");
        } finally {
            setRawExportButton(false, "Download Raw Extraction");
        }
    }


    /* =======================================================
       GENERATE DATASET BUTTON
    ======================================================= */

    if (generateDatasetBtn) {
        generateDatasetBtn.addEventListener(
            "click",
            generateDataset
        );
    }


    /* =======================================================
       GENERATE MASTER DATASET
    ======================================================= */

    async function generateDataset() {
        if (isGenerating) {
            return;
        }

        if (sampleNames.length === 0) {
            addLog(
                "Process GCMS files before generating a dataset.",
                "warning"
            );

            return;
        }

        const clinicalSamples = sampleNames.filter(
            sample =>
                (sampleRoles[sample] || "Clinical Sample") ===
                "Clinical Sample"
        );

        const missingClassifications = clinicalSamples.filter(
            sample => !classifications[sample]
        );

        if (missingClassifications.length > 0) {
            addLog(
                `Assign a clinical classification to: ${
                    missingClassifications.join(", ")
                }`,
                "warning"
            );

            setStatus(
                "Clinical classifications incomplete",
                "warning"
            );

            return;
        }

        // Keep UTAK review manual. Do not auto-approve any standard.
        const pendingUtaks = sampleNames.filter(
            sample =>
                sampleRoles[sample] === "UTAK / External Standard" &&
                (
                    !utakReviews[sample] ||
                    utakReviews[sample].status === "Pending Review"
                )
        );

        if (pendingUtaks.length > 0) {
            const proceed = window.confirm(
                `${pendingUtaks.length} UTAK sample(s) are still marked Pending Review.\n\n` +
                "The raw areas will be preserved, but these standards have not been accepted as suitable.\n\n" +
                "Do you want to generate the workbook anyway?"
            );

            if (!proceed) {
                addLog(
                    "Dataset generation paused until UTAK review is completed.",
                    "warning"
                );

                return;
            }
        }

        isGenerating = true;

        setGenerateButton(true, "Generating...");

        setStatus(
            "Generating dataset",
            "processing"
        );

        setWorkflowState(4);

        addLog(
            "Preparing sample roles and clinical classifications..."
        );

        addLog(
            "Preserving extracted raw peak areas without normalization."
        );

        try {
            const payload = {
                classifications: classifications,
                sample_roles: sampleRoles,
                utak_reviews: utakReviews
            };

            const response = await fetch(
                `/generate_dataset?_gcms_version=20261017`,
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify(payload),

                    cache: "no-store"
                }
            );

            if (!response.ok) {
                let errorMessage =
                    "Failed to generate the master dataset.";

                try {
                    const errorData = await response.json();

                    errorMessage =
                        errorData.error ||
                        errorData.message ||
                        errorMessage;

                    if (Array.isArray(errorData.missing_samples)) {
                        errorMessage +=
                            " Missing classifications: " +
                            errorData.missing_samples.join(", ");
                    }

                } catch (error) {
                    // Keep the default error message.
                }

                throw new Error(errorMessage);
            }

            const contentType =
                response.headers.get("content-type") || "";

            if (
                !contentType.includes("spreadsheet") &&
                !contentType.includes("application/vnd.openxmlformats") &&
                !contentType.includes("application/octet-stream")
            ) {
                let serverMessage =
                    "The server did not return an Excel workbook.";

                try {
                    const data = await response.json();

                    serverMessage =
                        data.error ||
                        data.message ||
                        serverMessage;

                } catch (error) {
                    // Keep the default error message.
                }

                throw new Error(serverMessage);
            }

            const blob = await response.blob();

            if (!blob || blob.size === 0) {
                throw new Error(
                    "The generated dataset was empty."
                );
            }

            const url = window.URL.createObjectURL(blob);

            const link = document.createElement("a");

            link.href = url;
            link.download = "GCMS_Master_Dataset.xlsx";

            document.body.appendChild(link);
            link.click();
            link.remove();

            window.URL.revokeObjectURL(url);

            addLog(
                "Master dataset generated successfully.",
                "success"
            );

            addLog(
                "GCMS_Master_Dataset.xlsx downloaded.",
                "success"
            );

            addLog(
                "Raw areas and UTAK review records are included in the workbook.",
                "success"
            );

            setStatus("Complete", "success");
            setWorkflowState(4);

            setGenerateButton(
                false,
                "Download Again"
            );

        } catch (error) {
            console.error(
                "Dataset generation error:",
                error
            );

            addLog(
                error.message ||
                "Failed to generate the master dataset.",
                "error"
            );

            setStatus(
                "Generation failed",
                "error"
            );

            setGenerateButton(
                false,
                "Try Again"
            );

        } finally {
            isGenerating = false;

            updateClassificationProgress();
        }
    }


    /* =======================================================
       DRAG-AND-DROP VISUAL FEEDBACK
    ======================================================= */

    const uploadZone = document.querySelector(".upload-zone");

    if (uploadZone) {
        ["dragenter", "dragover"].forEach(eventName => {
            uploadZone.addEventListener(eventName, event => {
                event.preventDefault();
                uploadZone.classList.add("drag-over");
            });
        });

        ["dragleave", "drop"].forEach(eventName => {
            uploadZone.addEventListener(eventName, event => {
                event.preventDefault();
                uploadZone.classList.remove("drag-over");
            });
        });

        uploadZone.addEventListener("drop", event => {
            const droppedFiles = Array.from(
                event.dataTransfer.files || []
            );

            const xlsxFiles = droppedFiles.filter(file =>
                file.name.toLowerCase().endsWith(".xlsx")
            );

            if (xlsxFiles.length === 0) {
                addLog(
                    "No .xlsx files were detected in the dropped files.",
                    "warning"
                );

                return;
            }

            addLog(
                `${xlsxFiles.length} .xlsx file(s) detected. Use Browse Folder to select the folder for processing.`,
                "warning"
            );
        });
    }


    /* =======================================================
       INITIAL STATE
    ======================================================= */

    resetSampleState();

    setWorkflowState(1);

    setStatus("Ready", "ready");

    setGenerateButton(
        true,
        "Generate Master Dataset"
    );
}
