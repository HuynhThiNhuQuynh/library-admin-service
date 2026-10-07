const express = require('express');
const cors = require('cors');
require('dotenv').config({ path: '../.env' });

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 5004;

// API Dummy test Admin Dashboard
app.get('/api/v1/admin/dashboard', (req, res) => {
  res.json({
    success: true,
    message: "Admin Service kết nối thành công!",
    data: {
      total_users: 10,
      total_books: 50,
      total_borrows: 5
    }
  });
});

app.listen(PORT, () => {
  console.log(`Admin Service running on http://localhost:${PORT}`);
});