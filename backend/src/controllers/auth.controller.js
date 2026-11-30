import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { validatePassword } from '../utils/passwordValidator.js';
import { verifyGoogleIdToken } from '../services/googleAuth.service.js';

// Regex for basic email format validation
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const GUEST_EMAIL_SUFFIX = '@arena.local';

/** Signs the 7-day session JWT, sets it as the httpOnly cookie, and returns it for the bearer header. */
function issueSession(res, user) {
  const token = jwt.sign({ id: user.id, email: user.email }, env.JWT_SECRET, { expiresIn: "7d" });
  const isProd = process.env.NODE_ENV === "production";
  res.cookie("accessToken", token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "None" : "Lax",
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  });
  return token;
}

export const register = asyncHandler(async (req, res) => {
  const { name, password } = req.body ?? {};
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

  if (!name || typeof name !== 'string' || name.trim() === "") {
    throw new ApiError(400, "Name is required");
  }

  if (!email || !emailRegex.test(email)) {
    throw new ApiError(400, "Valid email is required");
  }

  // Validate password strength
  const passwordValidation = validatePassword(password);
  if (!passwordValidation.isValid) {
    throw new ApiError(400, passwordValidation.message);
  }

  // Check if user already exists
  const existingUser = await prisma.user.findUnique({
    where: { email }
  });

  if (existingUser) {
    throw new ApiError(409, "User with this email already exists");
  }

  // Hash password
  const hashedPassword = await bcrypt.hash(password, 10);

  // Create user
  const user = await prisma.user.create({
    data: {
      name: name.trim(),
      email,
      password: hashedPassword
    },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true
    }
  });

  const token = issueSession(res, user);

  res.status(201).json(
    new ApiResponse(
      201, 
      { 
        user,
        token,
        passwordStrength: passwordValidation.isStrong ? "strong" : "weak" 
      }, 
      "User registered successfully"
    )
  );
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body ?? {};

  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    throw new ApiError(400, "Email and password are required");
  }

  // Find user
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() }
  });

  if (!user) {
    throw new ApiError(401, "Invalid user credentials");
  }

  // Accounts created through Google have no password.
  if (!user.password) {
    throw new ApiError(401, "This account uses Google sign-in. Continue with Google instead.");
  }

  // Verify password
  const isPasswordValid = await bcrypt.compare(password, user.password);
  if (!isPasswordValid) {
    throw new ApiError(401, "Invalid user credentials");
  }

  const token = issueSession(res, user);

  res.status(200).json(
    new ApiResponse(
      200,
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email
        },
        token
      },
      "Logged in successfully"
    )
  );
});

/**
 * If the request still carries a guest session, move that guest's battles to the account the
 * person just signed in to and delete the guest, so history from before sign-in is kept.
 * Best effort: a missing, expired or non-guest token is ignored.
 */
async function adoptGuestBattles(req, userId) {
  const token = req.header("Authorization")?.replace("Bearer ", "");
  if (!token) return 0;
  let decoded;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET);
  } catch {
    return 0;
  }
  if (!decoded?.id || decoded.id === userId || !decoded.email?.endsWith(GUEST_EMAIL_SUFFIX)) return 0;

  const guest = await prisma.user.findUnique({ where: { id: decoded.id } });
  if (!guest || !guest.email.endsWith(GUEST_EMAIL_SUFFIX)) return 0;

  const [moved] = await prisma.$transaction([
    prisma.battle.updateMany({ where: { userId: guest.id }, data: { userId } }),
    prisma.user.delete({ where: { id: guest.id } }),
  ]);
  return moved.count;
}

/**
 * POST /auth/google { credential } where credential is the ID token from Google Identity Services.
 * Signs in the account linked to that Google ID; otherwise links an existing account with the same
 * (Google-verified) email; otherwise creates a new password-less account.
 */
export const googleLogin = asyncHandler(async (req, res) => {
  const credential = req.body?.credential;
  if (typeof credential !== 'string' || !credential) {
    throw new ApiError(400, "Google credential is required");
  }

  const profile = await verifyGoogleIdToken(credential);
  const select = { id: true, name: true, email: true, googleId: true, createdAt: true };

  let user = await prisma.user.findUnique({ where: { googleId: profile.googleId }, select });
  let created = false;

  if (!user) {
    const byEmail = await prisma.user.findUnique({ where: { email: profile.email }, select });
    if (byEmail?.googleId) {
      // Same email, but already linked to a different Google account.
      throw new ApiError(409, "This email is linked to a different Google account");
    }
    if (byEmail) {
      user = await prisma.user.update({ where: { id: byEmail.id }, data: { googleId: profile.googleId }, select });
    } else {
      user = await prisma.user.create({
        data: { name: profile.name, email: profile.email, googleId: profile.googleId, password: null },
        select,
      });
      created = true;
    }
  }

  let adoptedBattles = 0;
  try {
    adoptedBattles = await adoptGuestBattles(req, user.id);
  } catch (err) {
    console.warn('Could not move guest battles to signed-in account:', err.message);
  }

  const token = issueSession(res, user);
  const { googleId: _googleId, ...publicUser } = user;

  res.status(created ? 201 : 200).json(
    new ApiResponse(
      created ? 201 : 200,
      { user: publicUser, token, created, adoptedBattles },
      created ? "Account created with Google" : "Signed in with Google"
    )
  );
});

export const logout = asyncHandler(async (req, res) => {
  const isProd = process.env.NODE_ENV === "production";
  const cookieOptions = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "None" : "Lax",
    expires: new Date(0) // immediately expire
  };

  res.cookie("accessToken", "", cookieOptions);

  res.status(200).json(
    new ApiResponse(200, null, "Logged out successfully")
  );
});

export const getMe = asyncHandler(async (req, res) => {
  const isGuest = req.user.email?.endsWith('@arena.local') || false;
  res.status(200).json(
    new ApiResponse(200, {
      ...req.user,
      isGuest
    }, "Current user details retrieved")
  );
});
