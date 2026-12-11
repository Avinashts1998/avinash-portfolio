import React, { ReactNode, useRef } from "react";
import { motion } from "motion/react";

interface ScrollRevealProps {
  key?: React.Key;
  children: ReactNode;
  delay?: number;
  className?: string;
  style?: React.CSSProperties;
  immediate?: boolean;
}

export default function ScrollReveal({ children, delay = 0, className = "", style = {}, immediate = false }: ScrollRevealProps) {
  // Lock initial reveal behavior on mount so clearing transition state later never unmounts or blinks children
  const skipRevealOnMountRef = useRef(immediate);
  const shouldSkip = skipRevealOnMountRef.current || immediate;

  return (
    <motion.div
      initial={shouldSkip ? false : { opacity: 0, y: 16 }}
      animate={shouldSkip ? { opacity: 1, y: 0 } : undefined}
      whileInView={shouldSkip ? undefined : { opacity: 1, y: 0 }}
      viewport={shouldSkip ? undefined : { once: true, margin: "-50px" }}
      style={style}
      transition={
        shouldSkip
          ? { duration: 0 }
          : {
              duration: 0.6,
              ease: [0.16, 1, 0.3, 1], // Custom premium easing curve
              delay,
            }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}
