# InvestorBot - LangGraph Press Release Generator

This bot uses a multi-agent LangGraph workflow to extract data from financial report templates (images/PDFs) and generate a professional analyst commentary for press releases.

## Features
- **Visual Extraction**: Uses Gemini 1.5 Pro Vision to parse complex tables and logic instructions.
- **Logic Mapping**: Automatically maps UVG percentages to qualitative ranges (e.g., "Mid-single digit").
- **Analyst Tone**: Generates commentary in a senior equity analyst style.
- **Validation Loop**: A validator agent checks the output against the template rules (e.g., innovation summary length, blank metric handling) and requests revisions if necessary.

## Installation

1.  **Install Dependencies**:
    ```bash
    pip install -r requirements.txt
    ```

2.  **Configure Azure OpenAI**:
    Update your `.env` file with your Azure credentials:
    ```env
    AZURE_OPENAI_API_KEY=your_azure_api_key
    AZURE_OPENAI_ENDPOINT=https://your-endpoint.openai.azure.com/
    AZURE_OPENAI_DEPLOYMENT_NAME=gpt-4o
    AZURE_OPENAI_API_VERSION=2024-05-01-preview
    ```

## Usage

### 1. Web UI (Recommended)
Launch the Streamlit interface to upload images and download Word files:
```bash
python3 -m streamlit run app.py
```

### 2. Command Line (Testing)
You can also run the bot by passing an image path to the `run_test.py` script. 
Make sure your Azure deployment supports **Vision** (GPT-4o is recommended).

Example usage in a script:
```python
from press_release_bot import app

# Define the input
inputs = {
    "image_path": "path/to/your/image.jpg", 
    "revision_count": 0
}

# Run the graph
state = app.invoke(inputs)

# Access the final commentary
print(state["drafted_commentary"])
```

## Workflow Structure
- **Extract**: Transcribes text and tables from visual input.
- **Understand**: Parses logic rules and maps metrics to ranges.
- **Generate**: Drafts the initial commentary.
- **Validate**: Rules-based check on the draft. If it fails, it loops back to the Generator with feedback.
