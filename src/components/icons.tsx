type IconProps = { className?: string };

export function ArrowIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 20 20" fill="none">
      <path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CheckIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 20 20" fill="none">
      <path d="m5 10 3 3 7-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GitHubIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="currentColor">
      <path fillRule="evenodd" d="M12 2C6.477 2 2 6.588 2 12.253c0 4.53 2.865 8.374 6.839 9.73.5.094.682-.222.682-.494 0-.243-.009-.888-.014-1.743-2.782.619-3.369-1.376-3.369-1.376-.454-1.182-1.11-1.496-1.11-1.496-.908-.636.069-.623.069-.623 1.003.072 1.531 1.056 1.531 1.056.892 1.566 2.341 1.114 2.91.852.091-.662.349-1.114.635-1.37-2.221-.259-4.555-1.139-4.555-5.067 0-1.12.39-2.034 1.03-2.752-.103-.26-.447-1.303.098-2.713 0 0 .84-.276 2.75 1.051A9.3 9.3 0 0 1 12 6.963a9.3 9.3 0 0 1 2.504.345c1.909-1.327 2.748-1.05 2.748-1.05.546 1.409.202 2.452.1 2.712.64.718 1.028 1.632 1.028 2.752 0 3.938-2.338 4.805-4.566 5.058.359.317.679.943.679 1.901 0 1.372-.013 2.479-.013 2.816 0 .275.18.593.688.493C19.138 20.366 22 16.524 22 12.253 22 6.588 17.523 2 12 2Z" clipRule="evenodd" />
    </svg>
  );
}
