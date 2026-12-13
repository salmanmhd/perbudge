import type { NextConfig } from "next"

const nextConfig: NextConfig = {
    output: 'standalone',
    experimental: {
        // Restore and bulk upload send the CSV to a server action.
        serverActions: { bodySizeLimit: '5mb' },
    },
}

export default nextConfig
