"use client";

import React, { useState, useEffect, useRef } from "react";
import { RefreshCw, AlertCircle } from "lucide-react";
import { startStaffGoogleOAuth } from "@/lib/customers/googleClientAuth";

interface GoogleLoginButtonProps {
  onSuccess?: (user: any) => void;
  onError?: (errorMessage: string) => void;
  buttonText?: string;
  className?: string;
  targetRole?: "admin" | "seller" | "production" | "any";
  returnTo?: string;
}

export const GoogleLoginButton: React.FC<GoogleLoginButtonProps> = ({
  onSuccess,
  onError,
  buttonText = "Entrar com o Google",
  className = "",
  targetRole = "any",
  returnTo,
}) => {
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const cancelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("google_auth_error");
    if (oauthError) {
      setErrorMessage(oauthError);
      onError?.(oauthError);
      params.delete("google_auth_error");
      const cleanQuery = params.toString();
      window.history.replaceState(
        {},
        "",
        window.location.pathname + (cleanQuery ? `?${cleanQuery}` : "")
      );
    }
    return () => {
      cancelRef.current?.();
    };
  }, [onError]);

  const handleClick = () => {
    setIsLoading(true);
    setErrorMessage("");
    cancelRef.current?.();

    const defaultDest =
      returnTo ||
      (targetRole === "seller"
        ? "/vendedor"
        : targetRole === "production"
        ? "/producao"
        : undefined);

    cancelRef.current = startStaffGoogleOAuth({
      returnTo: defaultDest,
      onSuccess: (user) => {
        setIsLoading(false);
        if (onSuccess) {
          onSuccess(user);
        } else if (returnTo) {
          window.location.href = returnTo;
        } else {
          window.location.href =
            user?.role === "seller"
              ? "/vendedor"
              : user?.role === "production"
              ? "/producao"
              : "/admin";
        }
      },
      onError: (err) => {
        setIsLoading(false);
        setErrorMessage(err);
        onError?.(err);
      },
      onSettled: () => {
        setIsLoading(false);
      },
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={isLoading}
        className={`w-full py-3.5 px-4 bg-white hover:bg-slate-50 text-slate-800 font-bold rounded-xl text-sm transition-all shadow-md hover:shadow-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${className}`}
      >
        {isLoading ? (
          <>
            <RefreshCw className="w-4 h-4 animate-spin text-slate-600" />
            <span className="text-slate-600">Autenticando com Google...</span>
          </>
        ) : (
          <>
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span className="font-semibold text-slate-800">{buttonText}</span>
          </>
        )}
      </button>

      {errorMessage && (
        <div className="mt-2.5 p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-xs flex items-center gap-2 animate-in fade-in">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}
    </>
  );
};
