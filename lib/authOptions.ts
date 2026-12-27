import "server-only";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { getUserByAuthId } from "./repository";
import { getCoordinatorRoutesForStudent, getPasswordOverride } from "./saitmStore";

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

        const override = getPasswordOverride(user.authId);
        const hashToVerify = override ? override.passwordHash : user.passwordHash;
        const valid = await bcrypt.compare(credentials.password, hashToVerify);
        if (!valid) return null;

        const coordinatorRoutes =
          user.role === "student" && user.studentId
            ? getCoordinatorRoutesForStudent(user.studentId)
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
        token.forcePasswordChange = Boolean((user as any).forcePasswordChange);
      }
      if (trigger === "update" && session?.forcePasswordChange === false) {
        token.forcePasswordChange = false;
      }
      // Refresh coordinator route assignments dynamically if student logs in
      if (token.role === "student" && token.studentId) {
        token.coordinatorRoutes = getCoordinatorRoutesForStudent(token.studentId);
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
