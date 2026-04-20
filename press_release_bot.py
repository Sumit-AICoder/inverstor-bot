from docx import Document
from docx.shared import Pt
import os
import json
import base64
from typing import Annotated, Dict, List, TypedDict, Optional
from pydantic import BaseModel, Field
from langchain_openai import AzureChatOpenAI
from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.graph import StateGraph, END
from PIL import Image
from io import BytesIO
from dotenv import load_dotenv

load_dotenv()

# --- 1. Data Models (Pydantic) ---

class Metric(BaseModel):
    field: str
    value: Optional[str] = None
    usg: Optional[str] = None
    uvg: Optional[str] = None
    additional_remarks: Optional[str] = None

class Section(BaseModel):
    section_name: str
    metrics: List[Metric]

class ExtractedData(BaseModel):
    title: str
    date: str
    consolidated_results: List[Metric]
    sections: List[Section]
    logic_instructions: List[str]

class WritingPlan(BaseModel):
    sections_to_include: List[str]
    key_highlights: List[str]
    tonality_guide: str = "Professional, Analyst, Commentary"

class ValidationResult(BaseModel):
    is_valid: bool
    feedback: Optional[str] = None

# --- 2. State Definition ---

class GraphState(TypedDict):
    image_path: Optional[str] = None
    input_word_path: Optional[str] = None
    extracted_data: Optional[Dict] = None
    writing_plan: Optional[Dict] = None
    drafted_commentary: Optional[str] = None
    validation_feedback: Optional[str] = None
    feedback_history: Optional[List[Dict[str, str]]] = None # [{section: "...", prompt: "..."}]
    revision_count: int
    output_word_path: Optional[str] = None

# --- 3. Node Implementations ---
def get_model(temperature=0):
    return AzureChatOpenAI(
        azure_deployment=os.getenv("AZURE_OPENAI_DEPLOYMENT_NAME"),
        openai_api_version=os.getenv("AZURE_OPENAI_API_VERSION"),
        azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT"),
        api_key=os.getenv("AZURE_OPENAI_API_KEY"),
        temperature=temperature,
        request_timeout=180.0, # Increased to 180s for slow responses
        max_retries=3
    )

def extract_data(state: GraphState):
    if state.get("extracted_data"):
        print("\n[STEP 1/4] --- SKIPPING DATA EXTRACTION (Already present) ---")
        return {"revision_count": 0}

    print("\n[STEP 1/4] --- EXTRACTING DATA ---")
    image_path = state.get("image_path")
    word_path = state.get("input_word_path")
    
    llm = get_model(temperature=0)
    
    if image_path:
        print(f"Processing image: {image_path}")
        with open(image_path, "rb") as f:
            image_data = base64.b64encode(f.read()).decode("utf-8")
        
        prompt = """
        Extract all financial metrics and qualitative remarks from this press release template.
        Include Consolidated Results, Category Segments, and the qualitative logic table.
        Return JSON matching ExtractedData schema.
        """
        
        message = HumanMessage(
            content=[
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_data}"}},
            ]
        )
        
        structured_llm = llm.with_structured_output(ExtractedData)
        response = structured_llm.invoke([message])
        print(f"Extraction successful: {response.title}")
        return {"extracted_data": response.dict(), "revision_count": 0}
    
    elif word_path:
        print(f"Processing Word document: {word_path}")
        doc = Document(word_path)
        full_text = []
        for para in doc.paragraphs:
            full_text.append(para.text)
        text_content = "\n".join(full_text)
        
        prompt = f"""
        Extract all financial metrics and qualitative remarks from the following text extracted from a Word template.
        Include Consolidated Results, Category Segments, and the qualitative logic table.
        Return JSON matching ExtractedData schema.
        
        Text Content:
        {text_content}
        """
        
        structured_llm = llm.with_structured_output(ExtractedData)
        response = structured_llm.invoke(prompt)
        print(f"Extraction successful: {response.title}")
        return {"extracted_data": response.dict(), "revision_count": 0}
    
    else:
        raise ValueError("No input file provided (neither image nor word).")
def generate_commentary(state: GraphState):
    rev_num = state.get("revision_count", 0)
    history = state.get("feedback_history", [])
    existing_draft = state.get("drafted_commentary", "")
    
    is_refinement = len(history) > 0 or rev_num > 0
    
    if not is_refinement:
        print("[STEP 2/4] --- ANALYZING DATA & DRAFTING INITIAL COMMENTARY ---")
    else:
        print(f"[STEP 2/4] --- REFINING COMMENTARY (Iteration {rev_num+1}) ---")
        
    data = state["extracted_data"]
    
    feedback_context = ""
    if history:
        feedback_context = "\nCRITICAL REFINEMENT INSTRUCTIONS (PRIORITY):\n"
        for item in history:
            section = item.get("section", "General")
            prompt = item.get("prompt", "")
            feedback_context += f"- TARGET [{section}]: {prompt}\n"

    # Use higher temperature for refinement to allow more creative adjustments
    llm = get_model(temperature=0.5 if is_refinement else 0)
    
    role_instruction = "Generate a professional press release commentary."
    if is_refinement and existing_draft:
        role_instruction = f"""
        Refine and edit the existing press release commentary provided below. 
        You MUST focus on the 'CRITICAL REFINEMENT INSTRUCTIONS' (listed below) which represent targeted user feedback.
        
        Guidelines for Refinement:
        1. If feedback targets a specific [SECTION], modify that section primarily.
        2. Maintain the metrics and facts from the raw data unless explicitly told to change them.
        3. Do NOT rewrite the entire document from scratch; preserve sections that haven't been targeted by feedback.
        4. Evolution: Feedback is cumulative. Ensure all previous feedback points in the history are still respected.
        
        EXISTING DRAFT TO REFINE:
        ---
        {existing_draft}
        ---
        """
    
    prompt = f"""
    {role_instruction}
    
    RAW DATA FOR REFERENCE: 
    {json.dumps(data, indent=2)}
    
    {feedback_context}
    
    MAPPING RULES (ALWAYS FOLLOW):
    1. UVG mapping: <0% = Subdued, 0% = Flat, 1-3% = Low-single digit, 4-6% = Mid-single digit, 7-10% = High-single digit, 10-15% = Double-digit, 15%+ = Strong double-digit.
    
    OUTPUT STRUCTURE:
    1. Title & Date/Location.
    2. 'Overview' (Consolidated): Use numeric percentages for USG and UVG.
    3. Dynamic Category Sections: USG = Numeric Percentage, UVG = Qualitative Range (calculated from mapping rules).
    4. CEO Quote section.
    5. Footnotes.
    
    Requirements:
    - If refining, do NOT ignore the previous draft, but significantly change segments targeted by feedback.
    - CONCISENESS is critical. Keep paragraphs focused.
    - Use EXACT category headers from data.
    """
    
    response = llm.invoke(prompt, max_tokens=4000)
    return {"drafted_commentary": response.content}

def validate_commentary(state: GraphState):
    print("[STEP 3/4] --- VALIDATING COMPLIANCE ---")
    draft = state["drafted_commentary"]
    
    llm = get_model(temperature=0)
    
    prompt = f"""
    Verify the draft:
    1. USG = Numeric %, UVG = Qualitative Range (categories).
    2. Consolidated results have raw percentages.
    3. Innovation remarks are brief.
    4. Professional tone.
    
    Text: {draft}
    
    Return ValidationResult JSON.
    """
    
    structured_llm = llm.with_structured_output(ValidationResult)
    validator_response = structured_llm.invoke(prompt)
    
    if validator_response.is_valid:
        print("Validation PASSED.")
        return {"validation_feedback": None}
    else:
        print(f"Validation FAILED: {validator_response.feedback}")
        return {
            "validation_feedback": validator_response.feedback,
            "revision_count": state["revision_count"] + 1
        }

def export_to_word(state: GraphState):
    print("[STEP 4/4] --- EXPORTING FINAL RESULT TO WORD ---")
    commentary = state["drafted_commentary"]
    output_filename = "InvestorBot_Press_Release.docx"
    
    # Use image_path or input_word_path to determine directory
    base_path = state.get("image_path") or state.get("input_word_path")
    output_path = os.path.join(os.path.dirname(base_path), output_filename)
    
    doc = Document()
    
    lines = commentary.split('\n')
    for line in lines:
        line = line.strip()
        if not line:
            continue
            
        if line.startswith("**") and line.endswith("**"):
            p = doc.add_paragraph()
            run = p.add_run(line.replace("**", ""))
            run.bold = True
            run.font.size = Pt(14)
        elif line.startswith("###") or line.startswith("####"):
            p = doc.add_paragraph()
            run = p.add_run(line.replace("#", "").strip())
            run.bold = True
            run.font.size = Pt(12)
        elif line.startswith("*") and line.endswith("*") and not line.startswith("---"):
            p = doc.add_paragraph()
            run = p.add_run(line.replace("*", ""))
            run.italic = True
        elif line.startswith("- "):
            doc.add_paragraph(line[2:], style='List Bullet')
        elif line.startswith("---"):
            continue
        else:
            doc.add_paragraph(line)
            
    doc.save(output_path)
    print(f"Word file saved successfully: {output_path}\n")
    return {"output_word_path": output_path}

# --- 4. Graph Construction ---

def should_continue(state: GraphState):
    if state["validation_feedback"] is None or state["revision_count"] >= 1: # Reduced to 1 revision
        if state["revision_count"] >= 1 and state["validation_feedback"] is not None:
            print("REVISION LIMIT REACHED. Proceeding with best-effort draft.")
        return "export"
    return "generate"

workflow = StateGraph(GraphState)

workflow.add_node("extract", extract_data)
workflow.add_node("generate", generate_commentary)
workflow.add_node("validate", validate_commentary)
workflow.add_node("export", export_to_word)

workflow.set_entry_point("extract")
workflow.add_edge("extract", "generate")
workflow.add_edge("generate", "validate")
workflow.add_conditional_edges(
    "validate",
    should_continue,
    {
        "generate": "generate",
        "export": "export"
    }
)
workflow.add_edge("export", END)

app = workflow.compile()

# --- 5. Driver ---

if __name__ == "__main__":
    print("LangGraph workflow compiled successfully.")

# --- 5. Driver ---

if __name__ == "__main__":
    # Ensure GOOGLE_API_KEY is set in .env
    # Example usage:
    # inputs = {"image_path": "template_image.jpg", "revision_count": 0}
    # for output in app.stream(inputs):
    #     print(output)
    print("LangGraph workflow compiled successfully.")
