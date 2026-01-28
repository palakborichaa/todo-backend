const User = require('../models/User');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { Resend } = require('resend');

// Initialize Resend
const resend = new Resend(process.env.RESEND_API_KEY);

/* ================= REGISTER ================= */
exports.register = async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // Validation
    if (!username || !email || !password) {
      return res.status(400).json({ message: 'Please provide all fields' });
    }

    // Check if user already exists
    const existingUser = await User.findOne({
      $or: [{ email }, { username }],
    });

    if (existingUser) {
      return res.status(400).json({ message: 'User already exists' });
    }

    // Generate verification token
    const verificationToken = crypto.randomBytes(32).toString('hex');

    // Create new user (unverified)
    const user = new User({
      username,
      email,
      password,
      verificationToken,
      verificationTokenExpiry: Date.now() + 60 * 60 * 1000, // 1 hour
    });

    await user.save();

    // 🔗 Verification link - Point to backend API, frontend will handle the response
    const verifyLink = `${process.env.APP_URL}/api/auth/verify/${verificationToken}`;

    // 📧 Send verification email using Resend
    await resend.emails.send({
      from: process.env.FROM_EMAIL, // onboarding@resend.dev
      to: email,
      subject: 'Verify your email',
      html: `
        <h3>Hello ${username}</h3>
        <p>Please verify your email by clicking the link below:</p>
        <a href="${verifyLink}">Verify Email</a>
        <p>This link will expire in 1 hour.</p>
      `,
    });

    res.status(201).json({
      message: 'Registration successful. Please check your email to verify your account.',
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: error.message });
  }
};

/* ================= VERIFY EMAIL ================= */
exports.verifyEmail = async (req, res) => {
  try {
    const { token } = req.params;

    const user = await User.findOne({
      verificationToken: token,
      verificationTokenExpiry: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({
        message: 'Invalid or expired verification link',
      });
    }

    user.isVerified = true;
    user.verificationToken = undefined;
    user.verificationTokenExpiry = undefined;

    await user.save();

    res.json({
      message: 'Email verified successfully. You can now login.',
    });

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/* ================= RESEND VERIFICATION EMAIL ================= */
exports.resendVerificationEmail = async (req, res) => {
  try {
    const { email } = req.body;

    // Validation
    if (!email) {
      return res.status(400).json({ message: 'Please provide an email' });
    }

    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.isVerified) {
      return res.status(400).json({ message: 'User is already verified' });
    }

    // Generate new verification token
    const verificationToken = crypto.randomBytes(32).toString('hex');
    user.verificationToken = verificationToken;
    user.verificationTokenExpiry = Date.now() + 60 * 60 * 1000; // 1 hour

    await user.save();

    // 🔗 Verification link
    const verifyLink = `${process.env.APP_URL}/api/auth/verify/${verificationToken}`;

    // 📧 Send verification email using Resend
    await resend.emails.send({
      from: process.env.FROM_EMAIL,
      to: email,
      subject: 'Verify your email',
      html: `
        <h3>Hello ${user.username}</h3>
        <p>Please verify your email by clicking the link below:</p>
        <a href="${verifyLink}">Verify Email</a>
        <p>This link will expire in 1 hour.</p>
      `,
    });

    res.json({
      message: 'Verification email sent. Please check your inbox.',
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: error.message });
  }
};

/* ================= LOGIN ================= */
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validation
    if (!email || !password) {
      return res.status(400).json({ message: 'Please provide email and password' });
    }

    const user = await User.findOne({ email });

    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    if (!user.isVerified) {
      return res.status(401).json({
        message: 'Please verify your email before logging in',
      });
    }

    const isPasswordValid = await user.comparePassword(password);

    if (!isPasswordValid) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({
        message: 'Server configuration error: JWT_SECRET not set',
      });
    }

    const token = jwt.sign({ id: user._id }, secret, {
      expiresIn: '7d',
    });

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
      },
    });

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
