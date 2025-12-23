import {
    FastifyPluginAsyncTypebox,
    Type,
} from '@fastify/type-provider-typebox'
import { StatusCodes } from 'http-status-codes'
import { exceptionHandler } from 'workflow-server-shared'
import { EnginePrincipal, PrincipalType } from 'workflow-shared'
import { BillingUsageType, usageService } from '../ee/platform-billing/usage/usage-service'
import { projectService } from '../project/project-service'
import { aiProviderService } from './ai-provider.service'
import { assertSafeHttpUrl } from '../helper/url-security'

export const proxyController: FastifyPluginAsyncTypebox = async (
    fastify,
    _opts,
) => {
    fastify.all('/:provider/*', ProxyRequest, async (request, reply) => {
        const { provider } = request.params
        const { projectId } = request.principal as EnginePrincipal


        const platformId = await projectService.getPlatformId(projectId)
        console.log('principal proxy', request.principal)
        const aiProvider = await aiProviderService.getOrThrow({
            platformId,
            provider,
            projectId,
        })
        console.log('principal proxy aiProvider', aiProvider);
        const exceededLimit = await usageService(request.log).aiTokensExceededLimit(projectId, 0)
        if (exceededLimit) {
            return reply.code(StatusCodes.PAYMENT_REQUIRED).send(
                makeOpenAiResponse(
                    'You have exceeded your AI tokens limit for this project.',
                    'ai_tokens_limit_exceeded',
                    {},
                ),
            )
        }

        const url = buildUrl(aiProvider.baseUrl, request.params['*'])
        try {
            const cleanHeaders = calculateHeaders(
                request.headers as Record<string, string | string[] | undefined>,
                aiProvider.config.defaultHeaders,
            )
            const response = await fetch(url, {
                method: request.method,
                headers: cleanHeaders,
                body: JSON.stringify(request.body),
            })

            const responseContentType = response.headers.get('content-type')

            const data = await parseResponseData(response, responseContentType)

            await usageService(request.log).increaseProjectAndPlatformUsage({ projectId, incrementBy: 1, usageType: BillingUsageType.AI_TOKENS })

            await reply.code(response.status).type(responseContentType ?? 'text/plain').send(data)
        }
        catch (error) {
            if (error instanceof Response) {
                const errorData = await error.json()
                await reply.code(error.status).send(errorData)
            }
            else {
                exceptionHandler.handle(error, request.log)
                await reply
                    .code(500)
                    .send({ message: 'An unexpected error occurred in the proxy' })
            }
        }
    })
}

async function parseResponseData(response: Response, responseContentType: string | null) {
    if (responseContentType?.includes('application/json')) {
        return response.json()
    }
    if (responseContentType?.includes('application/octet-stream')) {
        return Buffer.from(await response.arrayBuffer())
    }
    if (responseContentType?.includes('audio/') || responseContentType?.includes('video/') || responseContentType?.includes('image/')) {
        return Buffer.from(await response.arrayBuffer())
    }
    return response.text()
}

function makeOpenAiResponse(
    message: string,
    code: string,
    params: Record<string, unknown>,
) {
    return {
        error: {
            message,
            type: 'invalid_request_error',
            param: params,
            code,
        },
    }
}

function buildUrl(baseUrl: string, path: string): string {
    const base = new URL(baseUrl)
    if (!['http:', 'https:'].includes(base.protocol)) {
        throw new Error('Invalid protocol. Only HTTP and HTTPS are allowed.')
    }
    assertSafeHttpUrl({ url: base.toString() })

    // Disallow absolute URLs in the path to prevent overriding the base URL (SSRF).
    const normalizedPath = path.startsWith('/') ? path : `/${path}`
    if (normalizedPath.includes('://') || normalizedPath.startsWith('//')) {
        throw new Error('Invalid path. Absolute URLs are not allowed.')
    }

    const url = new URL(normalizedPath, base)
    if (url.origin !== base.origin) {
        throw new Error('Invalid path. Origin mismatch.')
    }
    assertSafeHttpUrl({ url: url.toString() })
    return url.toString()
}

const calculateHeaders = (
    requestHeaders: Record<string, string | string[] | undefined>,
    aiProviderDefaultHeaders: Record<string, string>,
): [string, string][] => {
    const forbiddenHeaders = [
        'authorization',
        'host',
        'content-length',
        'transfer-encoding',
        'connection',
        'keep-alive',
        'upgrade',
        'expect',
        'user-agent',
    ]
    const cleanedHeaders = Object.entries(requestHeaders).reduce(
        (acc, [key, value]) => {
            if (
                value !== undefined &&
                !forbiddenHeaders.includes(key.toLowerCase()) &&
                !key.toLowerCase().startsWith('x-')
            ) {
                acc[key as keyof typeof acc] = value
            }
            return acc
        },
        {} as Record<string, string | string[]>,
    )

    return Object.entries({
        ...cleanedHeaders,
        ...aiProviderDefaultHeaders,
    })
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [
            key,
            Array.isArray(value) ? value.join(',') : value!.toString(),
        ])
}

const ProxyRequest = {
    config: {
        allowedPrincipals: [PrincipalType.ENGINE],
    },
    schema: {
        description: 'Proxy a request to a third party service',
        params: Type.Object({
            provider: Type.String(),
            '*': Type.String(),
        }),
    },
}
