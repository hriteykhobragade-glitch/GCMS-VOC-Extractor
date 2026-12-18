from flask import Flask, render_template, request, send_file, jsonify, session
from werkzeug.utils import secure_filename
from extractor import process_folder
import os
import json
import shutil
import zipfile
import tempfile
import pandas as pd

from openpyxl import Workbook
from openpyxl.utils.dataframe import dataframe_to_rows


# =========================================================
# FLASK APP
# =========================================================

app = Flask(__name__)

app.secret_key = os.environ.get(
    "FLASK_SECRET_KEY",
    "gcms-voc-extractor-local-dev-key"
)

app.config["MAX_CONTENT_LENGTH"] = 500 * 1024 * 1024

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

UPLOAD_FOLDER = os.path.join(BASE_DIR, "uploads")
OUTPUT_FOLDER = os.path.join(BASE_DIR, "outputs")
VOC_REFERENCE_FILE = os.path.join(BASE_DIR, "voc_reference.json")

MAX_UPLOAD_FILES = 1000
MAX_EXTRACTED_SIZE = 2 * 1024 * 1024 * 1024

os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(OUTPUT_FOLDER, exist_ok=True)


# =========================================================
# HELPER FUNCTIONS
# =========================================================

def load_vocs():
    with open(VOC_REFERENCE_FILE, "r", encoding="utf-8") as file:
        return json.load(file)


def save_vocs(vocs):
    with open(VOC_REFERENCE_FILE, "w", encoding="utf-8") as file:
        json.dump(vocs, file, indent=4)


def error_response(message, status=400):
    return jsonify({
        "success": False,
        "error": message
    }), status


def write_dataframe_to_sheet(dataframe, worksheet):
    for row in dataframe_to_rows(
        dataframe,
        index=False,
        header=True
    ):
        worksheet.append(row)

    worksheet.freeze_panes = "A2"

    if worksheet.max_row > 0 and worksheet.max_column > 0:
        worksheet.auto_filter.ref = worksheet.dimensions

    for column_cells in worksheet.columns:
        max_length = max(
            (
                len(str(cell.value))
                if cell.value is not None
                else 0
            )
            for cell in column_cells
        )

        worksheet.column_dimensions[
            column_cells[0].column_letter
        ].width = min(max(max_length + 2, 12), 45)


def clear_upload_folder():
    os.makedirs(UPLOAD_FOLDER, exist_ok=True)

    for filename in os.listdir(UPLOAD_FOLDER):
        path = os.path.join(UPLOAD_FOLDER, filename)

        try:
            if os.path.isdir(path):
                shutil.rmtree(path)
            else:
                os.remove(path)
        except OSError:
            app.logger.warning(
                "Could not remove previous upload: %s",
                path
            )


def safe_relative_path(filename):
    """
    Normalize an uploaded relative path and reject unsafe paths.
    Supports folder paths sent by the browser.
    """

    filename = str(filename or "").replace("\\", "/")

    parts = filename.split("/")

    if not parts or any(
        part in ("", ".", "..")
        for part in parts
    ):
        raise ValueError("Invalid uploaded file path.")

    safe_parts = []

    for part in parts:
        safe_part = secure_filename(part)

        if not safe_part:
            raise ValueError("Invalid filename.")

        safe_parts.append(safe_part)

    return os.path.join(*safe_parts)


def save_uploaded_excel(uploaded_file, destination_root):
    """
    Save an uploaded Excel file while preserving its relative folder path.
    """

    relative_path = safe_relative_path(
        uploaded_file.filename
    )

    if os.path.splitext(relative_path)[1].lower() != ".xlsx":
        raise ValueError(
            "Only .xlsx files are supported inside uploaded folders."
        )

    destination = os.path.join(
        destination_root,
        relative_path
    )

    os.makedirs(
        os.path.dirname(destination),
        exist_ok=True
    )

    if os.path.exists(destination):
        raise ValueError(
            f"Duplicate upload path detected: {relative_path}"
        )

    uploaded_file.save(destination)


def extract_zip_safely(zip_file, destination_root, total_size):
    """
    Extract ZIP contents without allowing path traversal.
    Only Excel files are retained.
    """

    try:
        archive = zipfile.ZipFile(zip_file)
    except zipfile.BadZipFile:
        raise ValueError("One of the uploaded ZIP files is invalid.")

    with archive:
        for member in archive.infolist():

            if member.is_dir():
                continue

            if member.filename.startswith("__MACOSX/"):
                continue

            if member.filename.startswith("."):
                continue

            extension = os.path.splitext(
                member.filename
            )[1].lower()

            if extension != ".xlsx":
                continue

            if member.filename.startswith("~$"):
                continue

            relative_path = safe_relative_path(
                member.filename
            )

            total_size += member.file_size

            if total_size > MAX_EXTRACTED_SIZE:
                raise ValueError(
                    "The extracted ZIP contents exceed the 2 GB limit."
                )

            destination = os.path.join(
                destination_root,
                relative_path
            )

            os.makedirs(
                os.path.dirname(destination),
                exist_ok=True
            )

            if os.path.exists(destination):
                raise ValueError(
                    f"Duplicate file path detected in ZIP uploads: {relative_path}"
                )

            with archive.open(member) as source:
                with open(destination, "wb") as target:
                    shutil.copyfileobj(source, target)

    return total_size


# =========================================================
# HOME
# =========================================================

@app.route("/")
def home():
    return render_template("index.html")


# =========================================================
# VOC MANAGER
# =========================================================

@app.route("/vocs")
def vocs():
    try:
        data = load_vocs()

        voc_reference = [
            (
                voc["name"],
                float(voc["reference_rt"]),
                int(voc["mz"]),
                float(voc["threshold"]),
                voc.get("active", True)
            )
            for voc in data
        ]

        return render_template(
            "vocs.html",
            vocs=voc_reference
        )

    except Exception as error:
        app.logger.exception("Could not load VOC reference list")
        return f"Could not load VOC reference list: {error}", 500


# =========================================================
# UPDATE VOC
# =========================================================

@app.route("/vocs/update", methods=["POST"])
def update_voc():
    data = request.get_json(silent=True) or {}

    index = data.get("index")
    name = str(data.get("name", "")).strip()
    reference_rt = data.get("reference_rt")
    mz = data.get("mz")
    threshold = data.get("threshold")

    if index is None:
        return jsonify({
            "success": False,
            "message": "VOC index is required."
        }), 400

    if not name:
        return jsonify({
            "success": False,
            "message": "VOC name is required."
        }), 400

    try:
        index = int(index)
        reference_rt = float(reference_rt)
        mz = int(mz)
        threshold = float(threshold)
    except (ValueError, TypeError):
        return jsonify({
            "success": False,
            "message": "Invalid VOC values."
        }), 400

    if reference_rt < 0 or mz < 0 or threshold < 0:
        return jsonify({
            "success": False,
            "message": "VOC values cannot be negative."
        }), 400

    try:
        vocs_data = load_vocs()

        if index < 0 or index >= len(vocs_data):
            return jsonify({
                "success": False,
                "message": "Invalid VOC index."
            }), 400

        for i, voc in enumerate(vocs_data):
            if (
                i != index
                and voc["name"].strip().lower() == name.lower()
            ):
                return jsonify({
                    "success": False,
                    "message": "A VOC with this name already exists."
                }), 400

        vocs_data[index]["name"] = name
        vocs_data[index]["reference_rt"] = reference_rt
        vocs_data[index]["mz"] = mz
        vocs_data[index]["threshold"] = threshold

        save_vocs(vocs_data)

        return jsonify({
            "success": True,
            "message": "VOC updated successfully."
        })

    except Exception as error:
        app.logger.exception("Could not update VOC")
        return jsonify({
            "success": False,
            "message": str(error)
        }), 500


# =========================================================
# ADD VOC
# =========================================================

@app.route("/vocs/add", methods=["POST"])
def add_voc():
    data = request.get_json(silent=True) or {}

    name = str(data.get("name", "")).strip()
    reference_rt = data.get("reference_rt")
    mz = data.get("mz")
    threshold = data.get("threshold")

    if (
        not name
        or reference_rt is None
        or mz is None
        or threshold is None
    ):
        return jsonify({
            "success": False,
            "message": "All VOC fields are required."
        }), 400

    try:
        reference_rt = float(reference_rt)
        mz = int(mz)
        threshold = float(threshold)
    except (ValueError, TypeError):
        return jsonify({
            "success": False,
            "message": "RT, m/z, and threshold must be valid numbers."
        }), 400

    if reference_rt < 0 or mz < 0 or threshold < 0:
        return jsonify({
            "success": False,
            "message": "RT, m/z, and threshold cannot be negative."
        }), 400

    try:
        vocs_data = load_vocs()

        for voc in vocs_data:
            if voc["name"].strip().lower() == name.lower():
                return jsonify({
                    "success": False,
                    "message": "A VOC with this name already exists."
                }), 400

        vocs_data.append({
            "name": name,
            "reference_rt": reference_rt,
            "mz": mz,
            "threshold": threshold,
            "active": True
        })

        save_vocs(vocs_data)

        return jsonify({
            "success": True,
            "message": "VOC added successfully."
        })

    except Exception as error:
        app.logger.exception("Could not add VOC")
        return jsonify({
            "success": False,
            "message": str(error)
        }), 500


# =========================================================
# ENABLE / DISABLE VOC
# =========================================================

@app.route("/vocs/toggle", methods=["POST"])
def toggle_voc():
    data = request.get_json(silent=True) or {}
    index = data.get("index")

    if index is None:
        return jsonify({
            "success": False,
            "message": "VOC index is required."
        }), 400

    try:
        index = int(index)
        vocs_data = load_vocs()

        if index < 0 or index >= len(vocs_data):
            return jsonify({
                "success": False,
                "message": "Invalid VOC index."
            }), 400

        vocs_data[index]["active"] = not vocs_data[index].get(
            "active",
            True
        )

        save_vocs(vocs_data)

        return jsonify({
            "success": True,
            "active": vocs_data[index]["active"],
            "message": "VOC status updated successfully."
        })

    except Exception as error:
        app.logger.exception("Could not toggle VOC")
        return jsonify({
            "success": False,
            "message": str(error)
        }), 500


# =========================================================
# DELETE VOC
# =========================================================

@app.route("/vocs/delete", methods=["POST"])
def delete_voc():
    data = request.get_json(silent=True) or {}
    index = data.get("index")

    if index is None:
        return jsonify({
            "success": False,
            "message": "VOC index is required."
        }), 400

    try:
        index = int(index)
        vocs_data = load_vocs()

        if index < 0 or index >= len(vocs_data):
            return jsonify({
                "success": False,
                "message": "Invalid VOC index."
            }), 400

        deleted_name = vocs_data[index]["name"]
        del vocs_data[index]

        save_vocs(vocs_data)

        return jsonify({
            "success": True,
            "message": f"{deleted_name} deleted successfully."
        })

    except Exception as error:
        app.logger.exception("Could not delete VOC")
        return jsonify({
            "success": False,
            "message": str(error)
        }), 500


# =========================================================
# DOWNLOAD VOC LIST
# =========================================================

@app.route("/vocs/download")
def download_vocs():
    try:
        return send_file(
            VOC_REFERENCE_FILE,
            as_attachment=True,
            download_name="voc_reference.json"
        )
    except Exception as error:
        app.logger.exception("Could not download VOC list")
        return f"Could not download VOC list: {error}", 500
    # =========================================================
# PROCESS GCMS FILES
# =========================================================

@app.route("/process", methods=["POST"])
def process():

    uploaded_files = request.files.getlist("files")

    uploaded_files = [
        file for file in uploaded_files
        if file and file.filename
    ]

    if not uploaded_files:
        return error_response(
            "No files were uploaded. Select GCMS Excel files or ZIP files."
        )

    if len(uploaded_files) > MAX_UPLOAD_FILES:
        return error_response(
            f"Too many uploaded files. Maximum: {MAX_UPLOAD_FILES}."
        )

    clear_upload_folder()

    total_extracted_size = 0
    saved_count = 0
    zip_count = 0

    try:

        for uploaded_file in uploaded_files:

            filename = uploaded_file.filename.replace("\\", "/")

            extension = os.path.splitext(filename)[1].lower()

            if extension == ".zip":

                zip_count += 1

                with tempfile.NamedTemporaryFile(
                    suffix=".zip",
                    delete=False
                ) as temporary_zip:

                    uploaded_file.save(temporary_zip.name)
                    temporary_path = temporary_zip.name

                try:
                    total_extracted_size = extract_zip_safely(
                        temporary_path,
                        UPLOAD_FOLDER,
                        total_extracted_size
                    )
                finally:
                    os.remove(temporary_path)

            elif extension == ".xlsx":

                save_uploaded_excel(
                    uploaded_file,
                    UPLOAD_FOLDER
                )

                saved_count += 1

            else:
                return error_response(
                    f"Unsupported file type: {filename}. "
                    "Upload .xlsx files or .zip archives."
                )

        excel_files = []

        for root, dirs, filenames in os.walk(UPLOAD_FOLDER):

            dirs.sort()

            for filename in sorted(filenames):

                if filename.lower().endswith(".xlsx"):
                    if filename.startswith("~$"):
                        continue

                    excel_files.append(
                        os.path.join(root, filename)
                    )

        if not excel_files:
            return error_response(
                "No .xlsx GCMS files were found in the uploaded files or ZIP archives."
            )

        if len(excel_files) > MAX_UPLOAD_FILES:
            return error_response(
                f"Too many Excel files were found. Maximum: {MAX_UPLOAD_FILES}."
            )

        output_excel = os.path.join(
            OUTPUT_FOLDER,
            "Combined_Areas.xlsx"
        )

        process_folder(
            UPLOAD_FOLDER,
            output_excel
        )

        if not os.path.exists(output_excel):
            return error_response(
                "Extraction completed but no output Excel file was created.",
                500
            )

        area_df = pd.read_excel(output_excel)

        if area_df.empty:
            return error_response(
                "The extracted area matrix is empty.",
                500
            )

        if len(area_df.columns) < 2:
            return error_response(
                "The extracted output does not contain sample columns.",
                500
            )

        sample_names = [
            str(column)
            for column in area_df.columns[1:]
        ]

        session["sample_names"] = sample_names

        session.modified = True

        app.logger.info(
            "GCMS extraction completed. Excel files: %s, ZIP files: %s",
            len(excel_files),
            zip_count
        )

        return jsonify({
            "success": True,
            "sample_names": sample_names,
            "area_data": area_df.to_dict(orient="records")
        })

    except Exception as error:
        app.logger.exception("GCMS extraction failed")

        return error_response(
            f"GCMS extraction failed: {str(error)}",
            500
        )


# =========================================================
# EXPORT RAW EXTRACTION
# =========================================================

@app.route("/export_raw", methods=["GET", "POST"])
def export_raw():

    input_excel = os.path.join(
        OUTPUT_FOLDER,
        "Combined_Areas.xlsx"
    )

    if not os.path.exists(input_excel):
        return error_response(
            "No extracted results are available. Upload and process the GCMS files first."
        )

    try:
        raw_df = pd.read_excel(input_excel)

        if raw_df.empty or len(raw_df.columns) < 2:
            return error_response(
                "The raw extraction workbook is empty or does not contain sample columns.",
                500
            )

        output_raw = os.path.join(
            OUTPUT_FOLDER,
            "GCMS_Raw_Extraction.xlsx"
        )

        workbook = Workbook()

        raw_sheet = workbook.active
        raw_sheet.title = "Raw_Areas"

        write_dataframe_to_sheet(
            raw_df,
            raw_sheet
        )

        info_sheet = workbook.create_sheet("Read_Me")

        info_sheet.append(["GCMS Raw Extraction"])
        info_sheet.append([
            "This workbook contains the raw VOC peak-area matrix from the extractor."
        ])
        info_sheet.append([
            "No clinical classifications, normalization, or UTAK corrections were applied."
        ])
        info_sheet.append([
            "A zero means no peak met the configured matching criteria; it does not prove the compound is absent."
        ])

        info_sheet.column_dimensions["A"].width = 110

        workbook.save(output_raw)

    except Exception as error:
        app.logger.exception("Raw extraction export failed")

        return error_response(
            f"Could not create raw extraction workbook: {str(error)}",
            500
        )

    return send_file(
        output_raw,
        as_attachment=True,
        download_name="GCMS_Raw_Extraction.xlsx"
    )


# =========================================================
# GENERATE MASTER DATASET WITH UTAK REVIEW
# =========================================================

@app.route("/generate_dataset", methods=["POST"])
def generate_dataset():

    data = request.get_json(silent=True) or {}

    classifications = data.get("classifications", {})
    sample_roles = data.get("sample_roles", {})
    utak_reviews = data.get("utak_reviews", {})

    if not isinstance(classifications, dict):
        return error_response(
            "Classification data must be a dictionary."
        )

    if not isinstance(sample_roles, dict):
        return error_response(
            "Sample roles must be a dictionary."
        )

    if not isinstance(utak_reviews, dict):
        return error_response(
            "UTAK review data must be a dictionary."
        )

    sample_names = session.get("sample_names", [])

    if not sample_names:
        return error_response(
            "No extracted samples are available. Please process the GCMS files again."
        )

    valid_classes = {
        "Healthy",
        "Grade 1",
        "Grade 2",
        "Grade 3",
        "Grade 4",
        "Grade 5"
    }

    valid_roles = {
        "Clinical Sample",
        "UTAK / External Standard",
        "Exclude from Clinical Dataset"
    }

    valid_review_statuses = {
        "Pending Review",
        "Accepted",
        "Excluded"
    }

    normalized_roles = {}
    normalized_reviews = {}

    missing_classifications = []
    invalid_entries = []

    for sample in sample_names:

        role = sample_roles.get(
            sample,
            "Clinical Sample"
        ) or "Clinical Sample"

        if role not in valid_roles:
            invalid_entries.append(
                f"Invalid sample role for {sample}"
            )
            continue

        normalized_roles[sample] = role

        review = utak_reviews.get(sample, {}) or {}

        if not isinstance(review, dict):
            review = {}

        status = review.get(
            "status",
            "Pending Review"
        ) or "Pending Review"

        notes = str(
            review.get("notes", "") or ""
        ).strip()

        if status not in valid_review_statuses:
            invalid_entries.append(
                f"Invalid UTAK review status for {sample}"
            )
            continue

        normalized_reviews[sample] = {
            "status": status,
            "notes": notes
        }

        if role == "Clinical Sample":

            classification = classifications.get(
                sample,
                ""
            )

            if not classification:
                missing_classifications.append(sample)

            elif classification not in valid_classes:
                invalid_entries.append(
                    f"Invalid clinical classification for {sample}"
                )

    if invalid_entries:
        return error_response(
            "; ".join(invalid_entries)
        )

    if missing_classifications:
        return jsonify({
            "success": False,
            "error": (
                "Choose a clinical classification for every sample "
                "marked Clinical Sample."
            ),
            "missing_samples": missing_classifications
        }), 400

    input_excel = os.path.join(
        OUTPUT_FOLDER,
        "Combined_Areas.xlsx"
    )

    if not os.path.exists(input_excel):
        return error_response(
            "Combined_Areas.xlsx could not be found. Please process the GCMS files again."
        )

    try:
        raw_df = pd.read_excel(input_excel)

    except Exception as error:
        app.logger.exception("Could not read raw area matrix")

        return error_response(
            f"Could not read Combined_Areas.xlsx: {str(error)}",
            500
        )

    missing_columns = [
        sample for sample in sample_names
        if sample not in raw_df.columns
    ]

    if missing_columns:
        return error_response(
            "Some extracted samples are missing from the raw area matrix: "
            + ", ".join(missing_columns)
        )

    classification_rows = []
    utak_rows = []

    for sample in sample_names:

        role = normalized_roles.get(
            sample,
            "Clinical Sample"
        )

        clinical_class = (
            classifications.get(sample, "")
            if role == "Clinical Sample"
            else ""
        )

        classification_rows.append({
            "Sample": sample,
            "Sample_Role": role,
            "Clinical_Classification": clinical_class
        })

        if role == "UTAK / External Standard":

            review = normalized_reviews.get(
                sample,
                {
                    "status": "Pending Review",
                    "notes": ""
                }
            )

            utak_rows.append({
                "Sample": sample,
                "Review_Status": review["status"],
                "Review_Notes": review["notes"]
            })

    classification_df = pd.DataFrame(
        classification_rows,
        columns=[
            "Sample",
            "Sample_Role",
            "Clinical_Classification"
        ]
    )

    utak_df = pd.DataFrame(
        utak_rows,
        columns=[
            "Sample",
            "Review_Status",
            "Review_Notes"
        ]
    )

    output_master = os.path.join(
        OUTPUT_FOLDER,
        "GCMS_Master_Dataset.xlsx"
    )

    try:

        workbook = Workbook()

        raw_sheet = workbook.active
        raw_sheet.title = "Raw_Areas"

        classification_sheet = workbook.create_sheet(
            "Sample_Classification"
        )

        utak_sheet = workbook.create_sheet(
            "UTAK_Review"
        )

        healthy_sheet = workbook.create_sheet("Healthy")
        grade1_sheet = workbook.create_sheet("Grade_1")
        grade2_sheet = workbook.create_sheet("Grade_2")
        grade3_sheet = workbook.create_sheet("Grade_3")
        grade4_sheet = workbook.create_sheet("Grade_4")
        grade5_sheet = workbook.create_sheet("Grade_5")

        write_dataframe_to_sheet(
            raw_df,
            raw_sheet
        )

        write_dataframe_to_sheet(
            classification_df,
            classification_sheet
        )

        write_dataframe_to_sheet(
            utak_df,
            utak_sheet
        )

        class_sheet_map = {
            "Healthy": healthy_sheet,
            "Grade 1": grade1_sheet,
            "Grade 2": grade2_sheet,
            "Grade 3": grade3_sheet,
            "Grade 4": grade4_sheet,
            "Grade 5": grade5_sheet
        }

        for class_name, worksheet in class_sheet_map.items():

            class_samples = [
                sample
                for sample in sample_names
                if (
                    normalized_roles.get(
                        sample,
                        "Clinical Sample"
                    ) == "Clinical Sample"
                    and classifications.get(sample, "") == class_name
                )
            ]

            columns_to_keep = [raw_df.columns[0]]

            columns_to_keep.extend(
                sample
                for sample in class_samples
                if sample in raw_df.columns
            )

            class_df = raw_df[columns_to_keep].copy()

            write_dataframe_to_sheet(
                class_df,
                worksheet
            )

        for worksheet in workbook.worksheets:
            worksheet.sheet_state = "visible"

        workbook.active = 0

        workbook.save(output_master)

    except Exception as error:
        app.logger.exception("Master dataset generation failed")

        return error_response(
            f"Could not generate master dataset: {str(error)}",
            500
        )

    if not os.path.exists(output_master):
        return error_response(
            "Master dataset was not created.",
            500
        )

    app.logger.info(
        "Master dataset generated: %s",
        output_master
    )

    return send_file(
        output_master,
        as_attachment=True,
        download_name="GCMS_Master_Dataset.xlsx"
    )


# =========================================================
# RUN APP
# =========================================================

if __name__ == "__main__":
    app.run(
        debug=True
    )