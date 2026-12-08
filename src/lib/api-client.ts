export interface ApiResponse<T> {
    success: boolean;
    data: T;
    message?: string;
    error?: string;
    field?: string;
}

export class ApiError extends Error {
    status?: number;
    data?: any;

    constructor(message: string, status?: number, data?: any) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.data = data;
    }
}

/**
 * One refresh at a time for the whole page, shared by all 20 services (and tryRefresh): the refresh
 * token rotates, so a second refresh in parallel sends the token the first one just replaced, fails,
 * and signs the user out. Every service uses the same API_BASE_URL, so one promise is enough.
 */
let refreshing: Promise<boolean> | null = null;

export class ApiClient {
    protected baseUrl: string;

    constructor(baseUrl: string) {
        // FORCE ABSOLUTE URL: Ensure baseUrl starts with http/https
        let formattedBase = baseUrl.trim();
        if (!/^https?:\/\//i.test(formattedBase)) {
            formattedBase = `https://${formattedBase}`;
        }
        this.baseUrl = formattedBase.replace(/\/$/, '');
    }

    isAuthenticated(): boolean {
        if (typeof document === 'undefined') return false;
        return document.cookie.split(';').some(c => c.trim() === 'session_active=1');
    }

    clearAuthState(): void {
        if (typeof document !== 'undefined') {
            document.cookie = 'session_active=; Max-Age=0; path=/';
        }
    }

    protected refreshAccessToken(): Promise<boolean> {
        refreshing ??= this.refreshOnce().finally(() => {
            refreshing = null;
        });
        return refreshing;
    }

    private async refreshOnce(): Promise<boolean> {
        try {
            const response = await fetch(`${this.baseUrl}/auth/refresh`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
            });
            if (response.ok) {
                return true;
            }
            this.clearAuthState();
            return false;
        } catch {
            this.clearAuthState();
            return false;
        }
    }

    // `retried`: a 401 gets one refresh + retry. Without the cap, an endpoint that keeps
    // answering 401 while refresh succeeds loops forever (a rotating-token D1 write each lap).
    protected async request<T>(endpoint: string, options?: RequestInit, retried = false): Promise<T | null> {
        try {
            // Absolute URL construction
            const baseUrl = this.baseUrl;
            const cleanedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
            const url = `${baseUrl}${cleanedEndpoint}`;

            const headers: Record<string, string> = {
                'Content-Type': 'application/json',
                ...(options?.headers as Record<string, string>),
            };

            const response = await fetch(url, {
                ...options,
                headers,
                cache: 'no-store',
                credentials: 'include',
            });

            if (response.status === 401 && !retried && !endpoint.includes('/auth/login') && !endpoint.includes('/auth/refresh')) {
                const refreshed = await this.refreshAccessToken();
                if (refreshed) {
                    return this.request<T>(endpoint, options, true);
                }

                this.clearAuthState();
                if (typeof window !== 'undefined') {
                    // Admin pages sign in at /admin/login; everyone else at /login.
                    window.location.href = window.location.pathname.startsWith('/admin') ? '/admin/login' : '/login';
                }
                return null;
            }

            if (!response.ok) {
                // A 404 on a read means "this thing does not exist" - callers render
                // an empty/not-found state, so null is the meaningful answer. On a
                // write it means the target is gone: returning null would surface a
                // false "saved" toast, so it throws like any other API error.
                const method = (options?.method ?? 'GET').toUpperCase();
                if (response.status === 404 && (method === 'GET' || method === 'HEAD')) return null;
                const errorData = await response.json().catch(() => ({}));
                const errorMessage = errorData.error || errorData.message || `API Error: ${response.status} ${response.statusText}`;
                throw new ApiError(errorMessage, response.status, errorData);
            }

            const data: ApiResponse<T> = await response.json();

            if (data.success) {
                return data.data;
            }

            throw new ApiError(data.message || data.error || 'Unknown API Error', response.status, data);
        } catch (error) {
            if (error instanceof ApiError) throw error;
            const message = error instanceof Error ? error.message : 'Unknown error';
            console.error(`Request failed for ${endpoint}: ${message}`);
            throw error;
        }
    }

    async get<T>(endpoint: string): Promise<T | null> {
        return this.request<T>(endpoint, { method: 'GET' });
    }

    async post<T>(endpoint: string, body: any): Promise<T | null> {
        return this.request<T>(endpoint, {
            method: 'POST',
            body: JSON.stringify(body),
        });
    }

    async put<T>(endpoint: string, body: any): Promise<T | null> {
        return this.request<T>(endpoint, {
            method: 'PUT',
            body: JSON.stringify(body),
        });
    }

    async patch<T>(endpoint: string, body: any): Promise<T | null> {
        return this.request<T>(endpoint, {
            method: 'PATCH',
            body: JSON.stringify(body),
        });
    }

    async delete<T>(endpoint: string): Promise<T | null> {
        return this.request<T>(endpoint, { method: 'DELETE' });
    }
}
