/**
 * Authentication Provider Interface
 * Abstracts authentication operations across different backend providers
 */

export interface AuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  photoURL: string | null;
  getIdToken: () => Promise<string>;
}

/** Sign-in services besides email. */
export type SocialProvider = 'google' | 'apple';

export interface AuthCredential {
  email: string;
  password: string;
}

export interface UserUpdateProfile {
  displayName?: string;
  photoURL?: string;
}

export interface IAuthProvider {
  /**
   * Subscribe to authentication state changes
   * @param callback Function called when auth state changes
   * @returns Unsubscribe function
   */
  onAuthStateChanged(callback: (user: AuthUser | null) => void): () => void;

  /**
   * Sign in with email and password
   */
  signInWithEmailAndPassword(email: string, password: string): Promise<AuthUser>;

  /**
   * Create a new user with email and password
   */
  createUserWithEmailAndPassword(email: string, password: string, options?: { termsVersion?: string }): Promise<AuthUser>;

  /**
   * Which sign-in services are switched on in Supabase.
   */
  getSocialProviders(): Promise<SocialProvider[]>;

  /**
   * Leave for Google or Apple; the rider comes back to /login signed in.
   */
  signInWithProvider(provider: SocialProvider): Promise<void>;

  /**
   * Email a password-reset link that comes back to /reset-password on this site.
   */
  sendPasswordResetEmail(email: string): Promise<void>;

  /**
   * Set a new password for the signed-in user (used by /reset-password).
   */
  updatePassword(newPassword: string): Promise<void>;

  /**
   * Whether this browser currently has a signed-in session.
   */
  hasSession(): Promise<boolean>;

  /**
   * Send email verification to current user
   */
  sendEmailVerification(user: AuthUser): Promise<void>;

  /**
   * Apply an action code (e.g., email verification)
   */
  applyActionCode(code: string): Promise<void>;

  /**
   * Update user profile
   */
  updateProfile(user: AuthUser, profile: UserUpdateProfile): Promise<void>;

  /**
   * Sign out current user
   */
  signOut(): Promise<void>;

  /**
   * Get current authenticated user
   */
  getCurrentUser(): AuthUser | null;

  /**
   * Server-side: Verify ID token
   */
  verifyIdToken(token: string, forceRefresh?: boolean): Promise<{
    uid: string;
    email?: string;
    email_verified?: boolean;
  }>;

  /**
   * Server-side: Create session cookie
   */
  createSessionCookie(idToken: string, expiresIn: number): Promise<string>;

  /**
   * Server-side: Verify session cookie
   */
  verifySessionCookie(sessionCookie: string): Promise<{
    uid: string;
    email?: string;
  }>;

  /**
   * Get the client-side auth instance (for framework-specific needs)
   */
  getAuthInstance(): any;
}
