import sys
from press_release_bot import app

def main():
    image_path = "/Users/sumitsingh/Documents/Inverstorbot/WhatsApp Image 2026-03-26 at 21.05.40.jpeg"
    print(f"Running Press Release Bot on: {image_path}")
    
    inputs = {
        "image_path": image_path,
        "revision_count": 0
    }
    
    # Run the graph
    try:
        final_state = app.invoke(inputs)
        
        print("\n" + "="*50)
        print("FINAL GENERATED COMMENTARY:")
        print("="*50)
        print(final_state.get("drafted_commentary", "No commentary generated."))
        print("\n" + "="*50)
        print(f"WORD FILE EXPORTED TO: {final_state.get('output_word_path')}")
        print("="*50)
        
    except Exception as e:
        print(f"Error during execution: {e}")

if __name__ == "__main__":
    main()
