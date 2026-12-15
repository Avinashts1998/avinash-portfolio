import React, { ReactNode, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";

interface ScrollRevealProps {
  key?: React.Key;
  children: ReactNode;
  delay?: number;
  className?: string;
  style?: React.CSSProperties;
  immediate?: boolean;
}

export default function ScrollReveal({
  children,
  delay = 0,
  className = "",
  style = {},
  immediate = false,
}: ScrollRevealProps) {
  const prefersReducedMotion = useReducedMotion();
  // Lock initial reveal behavior on mount so clearing transition state later never unmounts or blinks children
  const skipRevealOnMountRef = useRef(immediate);
  const shouldSkip = skipRevealOnMountRef.current || immediate || Boolean(prefersReducedMotion);

  return (
    <motion.div
      initial={shouldSkip ? false : { opacity: 0, y: 18 }}
      animate={shouldSkip ? { opacity: 1, y: 0 } : undefined}
      whileInView={shouldSkip ? undefined : { opacity: 1, y: 0 }}
      viewport={shouldSkip ? undefined : { once: true, amount: "some", margin: "0px 0px -4% 0px" }}
      style={style}
      transition={
        shouldSkip
          ? { duration: 0 }
          : {
              duration: 0.65,
              ease: [0.22, 1, 0.36, 1],
              delay,
            }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}
