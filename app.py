import streamlit as st
import os
import tempfile
from press_release_bot import app
import base64

st.set_page_config(page_title="InvestorBot - Press Release Generator", page_icon="📈", layout="wide")

st.title("📈 InvestorBot")
st.subheader("Generate Professional Press Release Commentary from Financial Templates")

st.sidebar.header("Configuration")
st.sidebar.info("Upload a financial report template (Image) to generate a professional analyst commentary in Word format.")

uploaded_file = st.file_uploader("Upload Template Image", type=["jpg", "jpeg", "png"])

if uploaded_file is not None:
    # Display the uploaded image
    st.image(uploaded_file, caption="Uploaded Template", use_column_width=True)
    
    if st.button("Generate Press Release"):
        with st.spinner("Processing image and generating commentary... (This may take 1-2 minutes)"):
            # Save uploaded file to a temporary file
            with tempfile.NamedTemporaryFile(delete=False, suffix=os.path.splitext(uploaded_file.name)[1]) as tmp_file:
                tmp_file.write(uploaded_file.getvalue())
                tmp_path = tmp_file.name
            
            try:
                # Run the LangGraph workflow
                inputs = {"image_path": tmp_path, "revision_count": 0}
                
                # Show progress steps if possible (LangGraph streaming)
                # For simplicity in this UI, we'll just run invoke
                final_state = app.invoke(inputs)
                
                commentary = final_state.get("drafted_commentary", "Error: No commentary generated.")
                word_path = final_state.get("output_word_path")
                
                st.success("Commentary Generated Successfully!")
                
                col1, col2 = st.columns([2, 1])
                
                with col1:
                    st.markdown("### Generated Commentary")
                    st.markdown(commentary)
                
                with col2:
                    st.markdown("### Export")
                    if word_path and os.path.exists(word_path):
                        with open(word_path, "rb") as f:
                            btn = st.download_button(
                                label="Download as Word Document (.docx)",
                                data=f,
                                file_name="InvestorBot_Press_Release.docx",
                                mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                            )
                        st.info(f"File saved locally at: {word_path}")

            except Exception as e:
                st.error(f"An error occurred: {e}")
            finally:
                # Cleanup temp file
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)
else:
    st.info("Please upload an image file to get started.")

st.divider()
st.caption("Powered by LangGraph & Azure OpenAI GPT-4o Vision")
