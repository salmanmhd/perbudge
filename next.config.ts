import type { NextConfig } from "next"

const nextConfig: NextConfig = {
    output: 'standalone',
    // Lets other devices on the home network load the dev server.
    allowedDevOrigins: ['192.168.29.140'],
    // Lets an installed app notice that a newer version has been deployed.
    env: { NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA ?? 'dev' },
    experimental: {
        // Restore and bulk upload send the CSV to a server action.
        serverActions: { bodySizeLimit: '5mb' },
    },
}

export default nextConfig
