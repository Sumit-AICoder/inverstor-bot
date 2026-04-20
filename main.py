import os
import shutil
import uuid
import json
from typing import Optional
from fastapi import FastAPI, UploadFile, File, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from press_release_bot import app as langgraph_app
from docx import Document
from docx.shared import Pt

app = FastAPI(title="InvestorBot API")

# Enable CORS for React frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

UPLOAD_DIR = "uploads"
if not os.path.exists(UPLOAD_DIR):
    os.makedirs(UPLOAD_DIR)

class EditRequest(BaseModel):
    commentary: str
    original_file_path: str

class GrammarRequest(BaseModel):
    commentary: str

@app.post("/check-grammar")
async def check_grammar(request: GrammarRequest):
    from press_release_bot import get_model
    from langchain_core.messages import HumanMessage, SystemMessage
    
    llm = get_model(temperature=0)
    
    prompt = f"""
    Review and fix any spelling, punctuation, or grammar errors in the following press release commentary. 
    Maintain the professional tone and preserves all financial metrics and structured headers.
    Only return the corrected text.
    
    TEXT TO REVIEW:
    ---
    {request.commentary}
    ---
    """
    
    response = llm.invoke(prompt)
    return {"corrected_commentary": response.content}

@app.post("/upload")
async def upload_file(file: UploadFile = File(...)):
    file_extension = os.path.splitext(file.filename)[1].lower()
    if file_extension not in [".jpg", ".jpeg", ".png", ".docx"]:
        raise HTTPException(status_code=400, detail="Invalid file type. Only images and .docx files are allowed.")
    
    file_id = str(uuid.uuid4())
    file_path = os.path.join(UPLOAD_DIR, f"{file_id}{file_extension}")
    
    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    
    return {"file_path": file_path, "file_id": file_id, "file_type": "image" if file_extension != ".docx" else "word"}

@app.websocket("/ws/process")
async def websocket_process(websocket: WebSocket):
    await websocket.accept()
    try:
        data = await websocket.receive_text()
        params = json.loads(data)
        msg_type = params.get("type", "initial")
        file_path = params.get("file_path")
        file_type = params.get("file_type")
        extracted_data = params.get("extracted_data")
        feedback = params.get("feedback")
        feedback_history = params.get("feedback_history")
        
        inputs = {}
        if msg_type == "regenerate":
            if not extracted_data:
                await websocket.send_json({"error": "No extracted data provided for regeneration."})
                return
            inputs["extracted_data"] = extracted_data
            inputs["feedback_history"] = feedback_history or [{"section": "General", "prompt": feedback}]
            inputs["image_path"] = file_path # Keep for export node
            inputs["input_word_path"] = file_path # Keep for export node
        else:
            if not file_path or not os.path.exists(file_path):
                await websocket.send_json({"error": "File not found."})
                return
            if file_type == "image":
                inputs["image_path"] = file_path
            else:
                inputs["input_word_path"] = file_path
        
        inputs["revision_count"] = 0

        # Run LangGraph and stream updates
        async for event in langgraph_app.astream(inputs):
            # event is a dict where keys are node names
            node_name = list(event.keys())[0]
            node_data = event[node_name]
            
            # Send progress update
            progress_msg = {
                "step": node_name,
                "status": "completed",
                "data": node_data
            }
            await websocket.send_json(progress_msg)
            
        await websocket.send_json({"status": "all_done"})

    except WebSocketDisconnect:
        print("WebSocket disconnected")
    except Exception as e:
        await websocket.send_json({"error": str(e)})
    finally:
        await websocket.close()

@app.post("/export")
async def export_word(request: EditRequest):
    commentary = request.commentary
    base_path = request.original_file_path
    
    output_filename = f"Final_{os.path.basename(base_path)}.docx"
    output_path = os.path.join(UPLOAD_DIR, output_filename)
    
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
        else:
            doc.add_paragraph(line)
            
    doc.save(output_path)
    
    return {"download_url": f"/download/{output_filename}"}

@app.get("/download/{filename}")
async def download_file(filename: str):
    file_path = os.path.join(UPLOAD_DIR, filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(file_path, filename=filename)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
