require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs').promises;
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';
const USERS_FILE = path.join(__dirname, 'data', 'users.json');
const TRANSACTIONS_FILE = path.join(__dirname, 'data', 'transactions.json');

// Middleware
app.use(cors());
app.use(express.json());

// Ensure data directory and users file exists
async function initializeDataStore() {
    try {
        // Create data directory if it doesn't exist
        await fs.mkdir(path.join(__dirname, 'data'), { recursive: true });
        
        // Check if users file exists, if not create it with default admin user
        try {
            await fs.access(USERS_FILE);
        } catch {
            const defaultAdmin = {
                userid: 'admin',
                password: await bcrypt.hash('admin123', 10),
                role: 'admin'
            };
            await fs.writeFile(USERS_FILE, JSON.stringify({ users: [defaultAdmin] }, null, 2));
        }

        // Initialize transactions file if it doesn't exist
        try {
            await fs.access(TRANSACTIONS_FILE);
        } catch {
            await fs.writeFile(TRANSACTIONS_FILE, JSON.stringify({ transactions: [] }, null, 2));
        }
    } catch (error) {
        console.error('Error initializing data store:', error);
    }
}

// Get users from filep
async function getUsers() {
    try {
        const data = await fs.readFile(USERS_FILE, 'utf8');
        return JSON.parse(data).users;
    } catch (error) {
        console.error('Error reading users file:', error);
        return [];
    }
}

// Save users to file
async function saveUsers(users) {
    try {
        await fs.writeFile(USERS_FILE, JSON.stringify({ users }, null, 2));
    } catch (error) {
        console.error('Error saving users:', error);
        throw new Error('Error saving user data');
    }
}

// Health check endpoint
app.get('/api/health', (req, res) => {
    try {
        res.json({
            status: 'ok',
            timestamp: new Date().toISOString(),
            uptime: process.uptime(),
            environment: process.env.NODE_ENV || 'development',
            memoryUsage: process.memoryUsage()
        });
    } catch (error) {
        res.status(500).json({ status: 'error', message: error.message });
    }
});

// Login endpoint
app.post('/api/login', async (req, res) => {
    try {
        const { userid, password } = req.body;
console.log(userid, password);
        // Validate input
        if (!userid || !password) {
            return res.status(400).json({ message: 'User ID and password are required' });
        }

        // Get users and find matching user
        const users = await getUsers();
        const user = users.find(u => u.userid === userid);
        console.log(users);

        if (!user) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        // Verify password
        const isValidPassword = await bcrypt.compare(password, user.password);
        if (!isValidPassword) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        // Generate JWT token
        const token = jwt.sign(
            { 
                userid: user.userid,
                role: user.role
            },
            JWT_SECRET,
            { expiresIn: '8h' }
        );

        res.header('Content-Type', 'application/json')
           .json({
            message: 'Login successful',
            token,
            user: {
                userid: user.userid,
                role: user.role
            }
        });

    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Register new user (admin only)
app.post('/api/users', async (req, res) => {
    try {
        const { userid, password, role } = req.body;
        
        // TODO: Add authentication middleware to ensure only admins can add users
        
        if (!userid || !password || !role) {
            return res.status(400).json({ message: 'All fields are required' });
        }

        const users = await getUsers();
        
        // Check if user already exists
        if (users.some(u => u.userid === userid)) {
            return res.status(400).json({ message: 'User ID already exists' });
        }

        // Hash password and create new user
        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = {
            userid,
            password: hashedPassword,
            role
        };

        users.push(newUser);
        await saveUsers(users);

        res.status(201).json({
            message: 'User created successfully',
            user: {
                userid: newUser.userid,
                role: newUser.role
            }
        });

    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Transaction helper functions
async function getTransactions() {
    try {
        const data = await fs.readFile(TRANSACTIONS_FILE, 'utf8');
        return JSON.parse(data).transactions;
    } catch (error) {
        console.error('Error reading transactions:', error);
        return [];
    }
}

async function saveTransactions(transactions) {
    try {
        await fs.writeFile(TRANSACTIONS_FILE, JSON.stringify({ transactions }, null, 2));
    } catch (error) {
        console.error('Error saving transactions:', error);
        throw new Error('Error saving transaction data');
    }
}

// Transaction endpoints
app.post('/api/transactions', async (req, res) => {
    try {
        const transaction = {
            id: Date.now().toString(),
            ...req.body,
            timestamp: new Date().toISOString()
        };

        const transactions = await getTransactions();
        transactions.push(transaction);
        await saveTransactions(transactions);

        res.status(201).json(transaction);
    } catch (error) {
        console.error('Error creating transaction:', error);
        res.status(500).json({ message: 'Error saving transaction' });
    }
});

app.get('/api/transactions/today', async (req, res) => {
    try {
        const transactions = await getTransactions();
        const today = new Date();
        const todayStr = today.toISOString().split('T')[0]; // Get YYYY-MM-DD

        let filtered = transactions.filter(tx => {
            const txDate = new Date(tx.timestamp);
            const txDateStr = txDate.toISOString().split('T')[0];
            return txDateStr === todayStr;
        });

        // If workerId is provided as a query param, filter by workerId
        const { workerId } = req.query;
        if (workerId) {
            filtered = filtered.filter(tx => tx.workerId === workerId);
        }

        res.json(filtered);
    } catch (error) {
        console.error('Error fetching today\'s transactions:', error);
        res.status(500).json({ message: 'Error fetching transactions' });
    }
});

// Get transactions by date range
app.get('/api/transactions', async (req, res) => {
    try {
        const { startDate, endDate } = req.query;
        const transactions = await getTransactions();

        if (startDate && endDate) {
            const start = new Date(startDate);
            const end = new Date(endDate);
            end.setHours(23, 59, 59, 999);

            const filteredTransactions = transactions.filter(tx => {
                const txDate = new Date(tx.timestamp);
                return txDate >= start && txDate <= end;
            });

            return res.json(filteredTransactions);
        }

        res.json(transactions);
    } catch (error) {
        console.error('Error fetching transactions:', error);
        res.status(500).json({ message: 'Error fetching transactions' });
    }
});

// Initialize data store and start server
// Vercel serverless function export
let initialized = false;
async function ensureInitialized() {
    if (!initialized) {
        await initializeDataStore();
        initialized = true;
    }
}

module.exports = async (req, res) => {
    await ensureInitialized();
    app(req, res);
};

// Local development: start server if run directly
if (require.main === module) {
    (async () => {
        await ensureInitialized();
        app.listen(PORT, () => {
            console.log(`Server running on http://localhost:${PORT}`);
        });
    })();
}
