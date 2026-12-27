'use client'

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Session, User } from 'next-auth'
import { signOut as nextAuthSignOut } from 'next-auth/react'

type AuthContextType = {
  session: Session | null
  isLoading: boolean
  isAuthenticated: boolean
  user: User | null
  signIn: () => void
  signOut: () => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const sessionRef = useRef<Session | null>(null)
  const router = useRouter()

  useEffect(() => {
    sessionRef.current = session
  }, [session])

  useEffect(() => {
    // Fetch initial session with timestamp to prevent browser caching
    fetch(`/api/auth/session?t=${Date.now()}`, { cache: 'no-store' })
      .then(res => res.json())
      .then(data => {
        setSession(data)
        setIsLoading(false)
      })
      .catch(() => {
        setSession(null)
        setIsLoading(false)
      })

    // Listen for session changes
    const refreshSession = () => {
      if (document.hidden) return
      fetch(`/api/auth/session?t=${Date.now()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(data => {
          if (JSON.stringify(data) !== JSON.stringify(sessionRef.current)) {
            setSession(data)
          }
        })
        .catch(() => setSession(null))
    }
    const interval = setInterval(refreshSession, 30000)
    document.addEventListener('visibilitychange', refreshSession)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshSession)
    }
  }, [])

  const signIn = async () => {
    router.push('/login')
  }

  const signOut = async () => {
    // Ensure the NextAuth session cookie is cleared and user is redirected
    await nextAuthSignOut({ callbackUrl: '/', redirect: true })
    setSession(null)
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        isLoading,
        isAuthenticated: !!session?.user,
        user: session?.user ?? null,
        signIn,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
