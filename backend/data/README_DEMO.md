# Sample E-Book for StudyLens Demo

## File
`backend/data/sample_ebook.pdf` — A PDF e-book with four distinct chapters:

1. **Database Systems** (SQL/NoSQL, Normalization, Indexing)
2. **Internet of Things (IoT)** (Architecture, Sensors, MQTT, Edge Computing)
3. **Lean Startup** (Build-Measure-Learn, MVP, Validated Learning, Pivot/Persevere)
4. **Cybersecurity Fundamentals** (CIA Triad, Encryption, Authentication, Network Security)

## How to Demo

### 1. Start the servers
```powershell
# Terminal 1 — Backend
cd backend
python -m flask run   # http://localhost:5000

# Terminal 2 — Frontend
cd frontend
npm run dev           # http://localhost:5173
```

### 2. Upload the e-book (teacher)
- Open the app → **Upload & Manage Materials**
- Upload `backend/data/sample_ebook.pdf`
- Navigate to the material detail page
- **Verify:** You should see an **Outline / Topic coverage** section listing all four chapters with sub-topics

### 3. Generate a quiz (student/teacher)
- Open the **AI Study Assistant** from that material card
- Select **Quiz** mode → click **Generate**
- **Verify:** Each generated question shows a `topicTag` matching one of the book's chapters (e.g., "Database Systems", "Internet of Things")

### 4. Take attempts
- Take 2–3 quizzes in that subject
- Mix correct and incorrect answers to get varied accuracy per chapter

### 5. Review strengths/weaknesses
- Go to **Progress / Analytics**
- **Chapter Mastery panel:** Each chapter shows accuracy %, correct/total, sample size (`n=`), and a status chip — Strong / Developing / Needs review / Not enough data
- Topics with fewer than 3 graded questions show "Not enough data"
- ≥70% accuracy shows **Strong**; below shows **Needs review**

## Expected Results

| Chapter | Status Example | Why |
|---|---|---|
| Database Systems | Strong | ≥70% accuracy, n≥3 |
| Internet of Things | Needs review | <70% accuracy, n≥3 |
| Lean Startup | Not enough data | <3 graded questions |
| Cybersecurity Fundamentals | Strong | ≥70% accuracy, n≥3 |

## API Verification

```bash
GET  /api/materials/<id>/outline       # Returns topic tree
POST /api/materials/<id>/outline/rebuild # Regenerates taxonomy
POST /api/quizzes/generate             # Questions return topicTag
```

## Notes

- The e-book is processed into a topic taxonomy (chapters → lessons), not summarized as one blob
- Each topic's excerpt is stored separately for quiz generation grounding
- Quiz questions are constrained to the extracted topic list via `allowed_topics`
- PDF upload is supported by the frontend (`.pdf,.docx,.pptx,.txt`)
