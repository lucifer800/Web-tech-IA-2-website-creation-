# Energy Cup Backend Setup Guide

## 📋 Prerequisites
- Node.js (v16+)
- MongoDB (local or Atlas cloud)  
- Gmail account (for email sending)

---

## 1️⃣ **MongoDB Setup**

### Option A: Local MongoDB (Mac)
```bash
brew tap mongodb/brew
brew install mongodb-community
brew services start mongodb-community
mongosh  # Should show: test>
```

### Option B: MongoDB Atlas (Cloud)
1. https://www.mongodb.com/cloud/atlas
2. Create free cluster
3. Get connection string
4. Update .env with MongoDB URI

---

## 2️⃣ **Gmail Setup for Emails**

### Create App Password (NOT your real password!)
1. https://myaccount.google.com/apppasswords
2. Select **Mail** and **Windows Computer**
3. Copy 16-character password
4. Update .env:
```
EMAIL_USER=your-email@gmail.com
EMAIL_PASSWORD=xxxx xxxx xxxx xxxx
```

---

## 3️⃣ **Environment Variables**

Edit `.env`:
```
PORT=5000
MONGODB_URI=mongodb://localhost:27017/energy-cup
EMAIL_USER=your-email@gmail.com
EMAIL_PASSWORD=your-16-char-password
NODE_ENV=development
```

---

## 4️⃣ **Install & Run**

```bash
npm install
npm start              # http://localhost:5000
# OR
npm run dev           # With auto-reload
```

---

## 5️⃣ **API Endpoints**

### POST /api/register
Receives registration data, saves to MongoDB, generates PDF, sends email

**Request:**
```json
{
  "college": "PDEU",
  "city": "Gandhinagar", 
  "leader": "Tanmay Modi",
  "phone": "+919876543210",
  "email": "tanmay@pdeu.ac.in",
  "selectedSports": ["Cricket", "Football"],
  "squads": {"cricket": 16, "football": 18},
  "accommodation": 5,
  "totalFee": 15000,
  "discount": 750
}
```

**Response:**
```json
{
  "success": true,
  "registrationId": "EC27-ABC123XYZ",
  "emailSent": true,
  "registration": { ... }
}
```

### GET /api/registrations
Returns all registrations

**Response:**
```json
{
  "success": true,
  "count": 42,
  "registrations": [ ... ]
}
```

---

## ✅ Next Steps

1. Update frontend RegistrationPage.jsx to call POST /api/register
2. Test end-to-end flow
3. Deploy to production

