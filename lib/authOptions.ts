import "server-only";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { getUserByAuthId } from "./repository";
import { dbGetCoordinatorRoutesForStudent, dbGetPasswordOverride } from "./supabaseSaitmStore";

const COORD_REFRESH_MS = 5 * 60 * 1000; // Refresh coordinator routes at most every 5 min

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        authId: { label: "Email or ID", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.authId || !credentials?.password) return null;

        const user = await getUserByAuthId(credentials.authId);
        if (!user || user.status !== "Active") return null;

        const override = await dbGetPasswordOverride(user.authId);
        const hashToVerify = override ? override.passwordHash : user.passwordHash;
        const valid = await bcrypt.compare(credentials.password, hashToVerify);
        if (!valid) return null;

        const coordinatorRoutes =
          user.role === "student" && user.studentId
            ? await dbGetCoordinatorRoutesForStudent(user.studentId)
            : [];

        return {
          id: user.userId,
          name: user.name,
          email: user.authId,
          role: user.role,
          route: user.route,
          vehicleId: user.vehicleId,
          studentId: user.studentId,
          coordinatorRoutes,
          forcePasswordChange: override ? override.forcePasswordChange : Boolean(user.forcePasswordChange),
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.role = (user as any).role;
        token.route = (user as any).route;
        token.vehicleId = (user as any).vehicleId;
        token.studentId = (user as any).studentId;
        token.userId = (user as any).id;
        token.coordinatorRoutes = (user as any).coordinatorRoutes || [];
        token.coordinatorCheckedAt = Date.now();
        token.forcePasswordChange = Boolean((user as any).forcePasswordChange);
        return token;
      }

      if (trigger === "update" && session?.forcePasswordChange === false) {
        token.forcePasswordChange = false;
      }

      // Only refresh coordinator routes when TTL expires (avoids 2 extra DB
      // round trips on EVERY single API call while API routes still enforce
      // real-time server-side authorization directly against Supabase).
      const lastChecked = (token.coordinatorCheckedAt as number) || 0;
      if (
        token.role === "student" &&
        token.studentId &&
        Date.now() - lastChecked > COORD_REFRESH_MS
      ) {
        token.coordinatorRoutes = await dbGetCoordinatorRoutesForStudent(token.studentId);
        token.coordinatorCheckedAt = Date.now();
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.role = token.role;
        session.user.route = token.route;
        session.user.vehicleId = token.vehicleId;
        session.user.studentId = token.studentId;
        session.user.id = token.userId;
        session.user.coordinatorRoutes = token.coordinatorRoutes || [];
        session.user.forcePasswordChange = Boolean(token.forcePasswordChange);
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};
