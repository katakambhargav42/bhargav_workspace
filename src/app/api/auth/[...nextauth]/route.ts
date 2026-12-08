import NextAuth from 'next-auth';
import { buildAuthOptions } from '@/server/auth/options';

const handler = NextAuth(buildAuthOptions());

export { handler as GET, handler as POST };
