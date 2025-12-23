import net from 'net'

export class UnsafeUrlError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'UnsafeUrlError'
    }
}

type AssertSafeHttpUrlParams = {
    url: string
    allowHttp?: boolean
}

export function assertSafeHttpUrl({
    url,
    allowHttp = true,
}: AssertSafeHttpUrlParams): void {
    let parsed: URL
    try {
        parsed = new URL(url)
    }
    catch {
        throw new UnsafeUrlError('Invalid URL')
    }

    if (parsed.username || parsed.password) {
        throw new UnsafeUrlError('Userinfo in URL is not allowed')
    }

    const protocol = parsed.protocol.toLowerCase()
    if (protocol !== 'https:' && !(allowHttp && protocol === 'http:')) {
        throw new UnsafeUrlError('Only HTTP(S) URLs are allowed')
    }

    const hostname = parsed.hostname.toLowerCase()
    if (!hostname) {
        throw new UnsafeUrlError('URL must include a hostname')
    }

    if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
        throw new UnsafeUrlError('Localhost is not allowed')
    }

    if (hostname.endsWith('.local') || hostname.endsWith('.internal') || hostname.endsWith('.lan')) {
        throw new UnsafeUrlError('Local network hostnames are not allowed')
    }

    if (hostname.includes('%')) {
        throw new UnsafeUrlError('Zone identifiers are not allowed')
    }

    const ipType = net.isIP(hostname)
    if (ipType === 4 && isPrivateOrReservedIpv4(hostname)) {
        throw new UnsafeUrlError('Private or reserved IPs are not allowed')
    }
    if (ipType === 6 && isPrivateOrReservedIpv6(hostname)) {
        throw new UnsafeUrlError('Private or reserved IPs are not allowed')
    }
}

function isPrivateOrReservedIpv4(ip: string): boolean {
    const parts = ip.split('.').map((p) => Number.parseInt(p, 10))
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
        return true
    }
    const [a, b, c, d] = parts

    if (a === 0) return true // 0.0.0.0/8
    if (a === 10) return true // 10.0.0.0/8
    if (a === 127) return true // 127.0.0.0/8
    if (a === 169 && b === 254) return true // 169.254.0.0/16 (link-local)
    if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12
    if (a === 192 && b === 168) return true // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 (CGNAT)

    if (a === 192 && b === 0 && c === 0) return true // 192.0.0.0/24
    if (a === 192 && b === 0 && c === 2) return true // 192.0.2.0/24 (TEST-NET-1)
    if (a === 198 && (b === 18 || b === 19)) return true // 198.18.0.0/15 (benchmarking)
    if (a === 198 && b === 51 && c === 100) return true // 198.51.100.0/24 (TEST-NET-2)
    if (a === 203 && b === 0 && c === 113) return true // 203.0.113.0/24 (TEST-NET-3)
    if (a === 255 && b === 255 && c === 255 && d === 255) return true // limited broadcast

    if (a >= 224) return true // multicast + reserved

    return false
}

function isPrivateOrReservedIpv6(ip: string): boolean {
    const lower = ip.toLowerCase()

    if (lower === '::' || lower === '::1') return true
    if (/^fe[89ab][0-9a-f]:/.test(lower)) return true // link-local fe80::/10
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true // unique-local fc00::/7

    // IPv4-mapped IPv6: ::ffff:127.0.0.1
    const mappedPrefix = '::ffff:'
    if (lower.startsWith(mappedPrefix)) {
        const v4 = lower.slice(mappedPrefix.length)
        if (net.isIP(v4) === 4) {
            return isPrivateOrReservedIpv4(v4)
        }
        return true
    }

    return false
}
