import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { 
  Upload, FileText, CheckCircle, Loader2, Download, Edit3, 
  RefreshCcw, Bold, Italic, Heading3, Heading4, List, Type, Info,
  Sparkles, DownloadCloud, FileDown
} from 'lucide-react';

const API_BASE = "http://localhost:8000";

// --- Helper Functions for Markdown/HTML Conversion ---
const mdToHtml = (md) => {
  if (!md) return "";
  return md
    .split('\n')
    .map(line => {
      const trimmed = line.trim();
      if (!trimmed) return "<p><br></p>";
      if (trimmed.startsWith("### ")) return `<h3>${trimmed.replace("### ", "")}</h3>`;
      if (trimmed.startsWith("#### ")) return `<h4>${trimmed.replace("#### ", "")}</h4>`;
      if (trimmed.startsWith("**") && trimmed.endsWith("**")) return `<p><strong>${trimmed.replace(/\*\*/g, "")}</strong></p>`;
      if (trimmed.startsWith("*") && trimmed.endsWith("*")) return `<p><em>${trimmed.replace(/\*/g, "")}</em></p>`;
      if (trimmed.startsWith("- ")) return `<li>${trimmed.replace("- ", "")}</li>`;
      return `<p>${line}</p>`;
    })
    .join('')
    .replace(/(<li>.*?<\/li>)/g, '<ul>$1</ul>')
    .replace(/<\/ul><ul>/g, '');
};

const htmlToMd = (html) => {
  const div = document.createElement('div');
  div.innerHTML = html;
  
  let md = [];
  const processNode = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent.trim();
      if (text) md.push(text);
      return;
    }
    
    const tagName = node.tagName;
    const text = node.innerText?.trim() || node.textContent?.trim();
    if (!text && tagName !== 'BR') return;

    if (tagName === 'H3') md.push(`### ${text}`);
    else if (tagName === 'H4') md.push(`#### ${text}`);
    else if (tagName === 'UL') {
      Array.from(node.childNodes).forEach(processNode);
    }
    else if (tagName === 'LI') {
      md.push(`- ${text}`);
    }
    else if (tagName === 'P' || tagName === 'DIV') {
      if (node.querySelector('strong') || node.tagName === 'STRONG' || node.style.fontWeight === 'bold') {
        md.push(`**${text}**`);
      } else if (node.querySelector('em') || node.tagName === 'EM' || node.style.fontStyle === 'italic') {
        md.push(`*${text}*`);
      } else if (text) {
        md.push(text);
      }
    } else if (text) {
      md.push(text);
    }
  };

  Array.from(div.childNodes).forEach(processNode);
  return md.join('\n');
};

const RichEditor = ({ value, onChange, disabled }) => {
  const editorRef = useRef(null);
  const isTyping = useRef(false);

  // Initial load and sync only when NOT typing
  useEffect(() => {
    if (!isTyping.current && editorRef.current) {
      const newHtml = mdToHtml(value);
      if (editorRef.current.innerHTML !== newHtml) {
        editorRef.current.innerHTML = newHtml;
      }
    }
  }, [value]);

  const handleInput = (e) => {
    isTyping.current = true;
    const newHtml = e.target.innerHTML;
    const md = htmlToMd(newHtml);
    onChange(md);
    
    // Reset typing flag after a delay to allow state to propagate
    setTimeout(() => {
      isTyping.current = false;
    }, 10);
  };

  const handleKeyDown = (e) => {
    isTyping.current = true;
  };

  const execCommand = (command, val = null) => {
    document.execCommand(command, false, val);
    handleInput(); // Trigger sync after command
  };

  return (
    <div className="editor-container">
      <div className="editor-toolbar">
        <button className="toolbar-btn" onClick={() => execCommand('bold')} title="Bold">
          <Bold size={18} />
        </button>
        <button className="toolbar-btn" onClick={() => execCommand('italic')} title="Italic">
          <Italic size={18} />
        </button>
        <div className="toolbar-divider"></div>
        <button className="toolbar-btn" onClick={() => execCommand('formatBlock', 'h3')} title="Heading 3">
          <Heading3 size={18} />
        </button>
        <button className="toolbar-btn" onClick={() => execCommand('formatBlock', 'h4')} title="Heading 4">
          <Heading4 size={18} />
        </button>
        <button className="toolbar-btn" onClick={() => execCommand('formatBlock', 'p')} title="Paragraph">
          <Type size={18} />
        </button>
        <div className="toolbar-divider"></div>
        <button className="toolbar-btn" onClick={() => execCommand('insertUnorderedList')} title="Bullet List">
          <List size={18} />
        </button>
      </div>
      
      <div
        ref={editorRef}
        className="rich-editor"
        contentEditable={!disabled}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        placeholder="Editor results will appear here..."
      />

      <div className="editor-footer">
        <div>Total sections: {value.split('\n').filter(Boolean).length}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Edit3 size={12} /> Live Editing Enabled
        </div>
      </div>
    </div>
  );
};

function App() {
  const [file, setFile] = useState(null);
  const [uploadData, setUploadData] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [currentStep, setCurrentStep] = useState(null);
  const [results, setResults] = useState(null);
  const [commentary, setCommentary] = useState("");
  const [extractedData, setExtractedData] = useState(null);
  const [feedbackPrompt, setFeedbackPrompt] = useState("");
  const [targetSection, setTargetSection] = useState("General");
  const [feedbackHistory, setFeedbackHistory] = useState([]);
  const [error, setError] = useState(null);
  const [steps, setSteps] = useState([
    { id: 'extract', label: 'Extraction', status: 'pending' },
    { id: 'generate', label: 'Drafting', status: 'pending' },
    { id: 'validate', label: 'Validation', status: 'pending' },
    { id: 'export', label: 'Exporting', status: 'pending' },
  ]);

  const [showGrammarModal, setShowGrammarModal] = useState(false);
  const [isCheckingGrammar, setIsCheckingGrammar] = useState(false);

  const [SUGGESTED_FEEDBACK] = useState({
    "General": [
      "Summarize to be more concise",
      "Make tone more formal",
      "Focus on strategic growth",
      "Highlight key risks"
    ],
    "CEO Quote": [
      "Make quote more optimistic",
      "Include sustainability goals",
      "Keep under 3 sentences",
      "Focus on digital transformation"
    ],
    "Default": [
      "Explain the UVG range in detail",
      "Compare to group average",
      "Mention market share gains",
      "Highlight innovation pipeline"
    ]
  });

  const ws = useRef(null);

  const handleFileUpload = async (event) => {
    const uploadedFile = event.target.files[0];
    if (!uploadedFile) return;

    setFile(uploadedFile);
    setIsUploading(true);
    setError(null);
    setResults(null);
    setCommentary("");
    setExtractedData(null);
    setFeedbackPrompt("");
    setSteps(steps.map(s => ({ ...s, status: 'pending' })));

    const formData = new FormData();
    formData.append('file', uploadedFile);

    try {
      const response = await axios.post(`${API_BASE}/upload`, formData);
      setUploadData(response.data);
      setIsUploading(false);
      startProcessing(response.data);
    } catch (err) {
      setError("Upload failed. Please try again.");
      setIsUploading(false);
    }
  };

  const startProcessing = (data, isRegenerate = false, historyOverride = null) => {
    setProcessing(true);
    setCurrentStep(isRegenerate ? 'generate' : 'extract');

    const socket = new WebSocket(`${API_BASE.replace('http', 'ws')}/ws/process`);
    ws.current = socket;

    socket.onopen = () => {
      const payload = {
        type: isRegenerate ? "regenerate" : "initial",
        file_path: data.file_path,
        file_type: data.file_type
      };
      
      if (isRegenerate) {
        payload.extracted_data = extractedData;
        payload.feedback_history = historyOverride || feedbackHistory;
      }
      
      socket.send(JSON.stringify(payload));
    };

    socket.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.error) {
        setError(msg.error);
        setProcessing(false);
        return;
      }

      if (msg.status === 'all_done') {
        setProcessing(false);
        setFeedbackPrompt("");
        return;
      }

      if (msg.step) {
        setSteps(prev => prev.map(s => {
          if (s.id === msg.step) return { ...s, status: 'completed' };
          return s;
        }));

        // Update current step index
        const stepIdx = steps.findIndex(s => s.id === msg.step);
        if (stepIdx < steps.length - 1) {
          setCurrentStep(steps[stepIdx + 1].id);
        }

        if (msg.step === 'extract' && msg.data.extracted_data) {
          setExtractedData(msg.data.extracted_data);
        }

        if (msg.step === 'generate' && msg.data.drafted_commentary) {
          setCommentary(msg.data.drafted_commentary);
        }

        if (msg.step === 'export') {
          setResults(msg.data);
        }
      }
    };

    socket.onclose = () => {
      setProcessing(false);
    };
  };

  const handleRegenerate = () => {
    if (!extractedData) return;
    const newFeedback = { section: targetSection, prompt: feedbackPrompt };
    const updatedHistory = [...feedbackHistory, newFeedback];
    setFeedbackHistory(updatedHistory);

    setSteps(steps.map(s => {
      if (s.id === 'extract') return { ...s, status: 'completed' };
      return { ...s, status: 'pending' };
    }));
    startProcessing(uploadData, true, updatedHistory);
  };

  const handleExport = () => {
    setShowGrammarModal(true);
  };

  const executeExport = async (textToExport = commentary) => {
    try {
      const response = await axios.post(`${API_BASE}/export`, {
        commentary: textToExport,
        original_file_path: uploadData.file_path
      });
      window.open(`${API_BASE}${response.data.download_url}`, '_blank');
    } catch (err) {
      setError("Export failed.");
    }
  };

  const handleDownloadWithCheck = async () => {
    setIsCheckingGrammar(true);
    try {
      const response = await axios.post(`${API_BASE}/check-grammar`, {
        commentary: commentary
      });
      const corrected = response.data.corrected_commentary;
      setCommentary(corrected);
      setShowGrammarModal(false);
      await executeExport(corrected);
    } catch (err) {
      setError("Grammar check failed. Downloading original...");
      setShowGrammarModal(false);
      await executeExport();
    } finally {
      setIsCheckingGrammar(false);
    }
  };

  const handleDownloadDirect = async () => {
    setShowGrammarModal(false);
    await executeExport();
  };

  return (
    <div className="app-container">
      <header className="header" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <img src="/unilever_logo.png" alt="Unilever Logo" style={{ height: '50px', objectFit: 'contain' }} />
        <div style={{ flex: 1 }}>
          <h1 style={{ margin: 0 }}>InvestorBot <span style={{ fontSize: '0.8rem', opacity: 0.6 }}>v2.0</span></h1>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Powered by Advanced Analytics</p>
        </div>
        <div className="button secondary" onClick={() => window.location.reload()}>
          <RefreshCcw size={16} /> Reset
        </div>
      </header>

      <main>
        {!uploadData && (
          <div className="card fade-in ingestion-hero">
            <div style={{ textAlign: 'center', marginBottom: '3rem' }}>
              <h2 style={{ fontSize: '2.5rem', marginBottom: '1rem', fontWeight: 800 }}>Financial Intelligence</h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '1.2rem', maxWidth: '600px', margin: '0 auto' }}>
                Seamlessly convert press release templates into professional analyst commentary.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '2rem', alignItems: 'flex-start' }}>
              <label className="file-box" style={{ flex: 2 }}>
                <input type="file" onChange={handleFileUpload} hidden accept=".jpg,.jpeg,.png,.docx" />
                <div className="file-box-icon">
                  <Upload size={64} strokeWidth={1.5} />
                </div>
                <h3>Drop your template here</h3>
                <p style={{ fontSize: '0.9rem', marginTop: '1rem', opacity: 0.6 }}>
                  Upload Image or Word Document (Max 20MB)
                </p>
              </label>

              <div className="features-grid" style={{ flex: 1 }}>
                <div className="feature-item">
                  <FileText className="feature-icon" size={24} />
                  <div>
                    <h4>Auto-Extraction</h4>
                    <p>OCR & NLP powered data capture</p>
                  </div>
                </div>
                <div className="feature-item">
                  <Edit3 className="feature-icon" size={24} />
                  <div>
                    <h4>Smart Drafting</h4>
                    <p>Professional analyst-style narrative</p>
                  </div>
                </div>
                <div className="feature-item">
                  <CheckCircle className="feature-icon" size={24} />
                  <div>
                    <h4>Validation</h4>
                    <p>Rules-based compliance check</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {isUploading && (
          <div className="card fade-in" style={{ textAlign: 'center', padding: '4rem' }}>
            <Loader2 className="animate-spin" size={48} style={{ margin: '0 auto 1rem', color: 'var(--primary)' }} />
            <h2>Uploading and preparing file...</h2>
          </div>
        )}

        {(processing || results || (uploadData && !results)) && (
          <div className="card fade-in">
            <div className="progress-container">
              {steps.map((step) => (
                <div key={step.id} className={`progress-step ${step.id === currentStep ? 'active' : ''} ${step.status === 'completed' ? 'completed' : ''}`}>
                  <div className="step-circle">
                    {step.status === 'completed' ? <CheckCircle size={16} /> : steps.indexOf(step) + 1}
                  </div>
                  <span className="step-label">{step.label}</span>
                </div>
              ))}
            </div>

            {error && (
              <div style={{ color: 'var(--error)', padding: '1rem', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '0.5rem', marginBottom: '1rem' }}>
                Error: {error}
              </div>
            )}

            {commentary && (
              <div className="fade-in">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                  <h3>Generated Commentary</h3>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button className="button" onClick={handleExport} disabled={processing}>
                      <Download size={18} /> Download Word
                    </button>
                  </div>
                </div>
                
                <RichEditor 
                  value={commentary} 
                  onChange={setCommentary} 
                  disabled={processing} 
                />

                <div className="refinement-container">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                    <h4>Refine results</h4>
                    <select 
                      className="section-selector"
                      value={targetSection}
                      onChange={(e) => setTargetSection(e.target.value)}
                      disabled={processing}
                    >
                      <option value="General">General Refinement</option>
                      {extractedData?.sections?.map(s => (
                        <option key={s.section_name} value={s.section_name}>{s.section_name}</option>
                      ))}
                      <option value="CEO Quote">CEO Quote</option>
                    </select>
                  </div>

                  {feedbackHistory.length > 0 && (
                    <div className="feedback-history">
                      {feedbackHistory.map((item, idx) => (
                        <div key={idx} className="history-item">
                          <span className="history-tag">{item.section}</span>
                          <span className="history-txt">{item.prompt}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="suggestions-wrapper">
                    <div className="suggestions-label">Suggested for {targetSection}</div>
                    <div className="suggestions-group">
                      {(SUGGESTED_FEEDBACK[targetSection] || SUGGESTED_FEEDBACK["Default"]).map((suggestion, idx) => (
                        <button 
                          key={idx} 
                          className="suggestion-chip"
                          onClick={() => setFeedbackPrompt(suggestion)}
                          disabled={processing}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="feedback-inner">
                    <textarea 
                      className="feedback-input"
                      placeholder={`Targeting: ${targetSection}...`}
                      value={feedbackPrompt}
                      onChange={(e) => setFeedbackPrompt(e.target.value)}
                      disabled={processing}
                    />
                    <button 
                      className="button" 
                      onClick={handleRegenerate}
                      disabled={processing || !feedbackPrompt.trim()}
                    >
                      {processing ? <Loader2 className="animate-spin" size={18} /> : <RefreshCcw size={18} />}
                      Refine
                    </button>
                  </div>

                  <div className="feedback-tips">
                    <Info className="tips-icon" size={20} />
                    <div className="tips-content">
                      <h5>Refinement Tip</h5>
                      <p>
                        Feedback is <strong>cumulative</strong>. You can target specific sections or the entire document. 
                        Try saying "Make this section shorter" or "Add a professional header".
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {processing && !commentary && (
              <div style={{ textAlign: 'center', padding: '3rem' }}>
                <Loader2 className="animate-spin" size={32} style={{ margin: '0 auto 1rem', color: 'var(--primary)' }} />
                <p>Running LangGraph AI agents...</p>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Step: {currentStep}</p>
              </div>
            )}
          </div>
        )}
      </main>

      {showGrammarModal && (
        <div className="modal-backdrop fade-in">
          <div className="modal-content">
            <div className="modal-icon">
              <Sparkles size={32} />
            </div>
            <h3 className="modal-title">Quality Check</h3>
            <p className="modal-description">
              Would you like to run a spell and grammar check before downloading your document? 
              This ensures professional-grade accuracy.
            </p>
            <div className="modal-actions">
              <button 
                className="modal-btn modal-btn-secondary" 
                onClick={handleDownloadDirect}
                disabled={isCheckingGrammar}
              >
                <FileDown size={18} /> Just Download
              </button>
              <button 
                className="modal-btn modal-btn-primary" 
                onClick={handleDownloadWithCheck}
                disabled={isCheckingGrammar}
              >
                {isCheckingGrammar ? (
                  <Loader2 className="animate-spin" size={18} />
                ) : (
                  <>
                    <DownloadCloud size={18} /> Check & Download
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
