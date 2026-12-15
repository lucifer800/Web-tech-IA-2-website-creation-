const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const app = express();

app.set('trust proxy', 1);

app.use(helmet());

const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

function isAllowedOrigin(origin) {
  return allowedOrigins.some(entry => {
    if (entry === '*') return true;
    if (entry.includes('*')) {
      const pattern = '^' + entry.split('*').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$';
      return new RegExp(pattern).test(origin);
    }
    return entry === origin;
  });
}

app.use(cors({
  origin: (origin, cb) => cb(null, !origin || isAllowedOrigin(origin)),
  methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// The Razorpay webhook needs the untouched request bytes to check its
// signature, so this router is mounted before the JSON body parser.
app.use('/api/payment', require('./routes/payment'));

app.use(express.json({ limit: '100kb' }));

const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many registration attempts. Please try again in 15 minutes.' },
});

mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/energy-cup')
  .then(() => console.log('MongoDB connected'))
  .catch(err => console.log('MongoDB error:', err));

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/meta', require('./routes/meta'));

app.post('/api/register', registerLimiter, require('./routes/register'));
app.get('/api/verify/:token', require('./routes/verifyEmail'));

app.use('/api/team', require('./routes/team'));
app.use('/api/admin', require('./routes/admin'));

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
