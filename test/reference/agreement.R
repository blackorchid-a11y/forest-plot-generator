# Agreement between two methods (Bland-Altman and friends).
#   Rscript test/reference/agreement.R > test/reference/agreement.json
# Base R has t.test, lm, aov and the noncentral t; DescTools has ICC and CCC.
# The rest is written out from the papers named.
suppressMessages({library(DescTools); library(jsonlite)})
num <- function(x) as.numeric(x)

# ------------------------------------------------------------- noncentral t
# pt() is only approximate when ncp > 37.62 and warns of lost digits well below
# that, so from 5 on it is integrated over the distribution of the SD. Below, the two agree to 1e-10.
pnct <- function(t, df, ncp) {
  if (abs(ncp) < 5) return(pt(t, df, ncp))
  spread <- 1 / sqrt(2 * df)
  f <- function(s) pnorm(t * s - ncp) * 2 * df * s * dchisq(df * s^2, df)
  integrate(f, max(0, 1 - 12 * spread), 1 + 12 * spread, rel.tol = 1e-13, abs.tol = 0, subdivisions = 4000)$value
}
qnct <- function(p, df, ncp) {
  if (abs(ncp) < 5) return(uniroot(function(t) pt(t, df, ncp) - p, ncp + c(-1, 1) * (8 + abs(ncp) * 3 + 60 / df^2), extendInt = "upX", tol = 1e-13)$root)
  uniroot(function(t) pnct(t, df, ncp) - p, ncp * c(0.7, 1.4), extendInt = "upX", tol = 1e-12)$root
}
nct <- lapply(list(c(0.025, 4, 4.4), c(0.975, 4, 4.4), c(0.05, 1, 2), c(0.975, 2, 3.4), c(0.5, 9, 0), c(0.025, 59, 15.2), c(0.975, 59, 15.2), c(0.995, 299, 33.9),
  c(0.025, 1999, 87.7), c(0.975, 1999, 87.7), c(0.05, 499, 57.6)), function(a) list(p = a[1], df = a[2], ncp = a[3], q = qnct(a[1], a[2], a[3])))
nctCdf <- lapply(list(c(2, 4, 1), c(-1, 7, 0.5), c(5, 12, 3), c(0, 5, 1.2), c(3, 3, -2)), function(a) list(t = a[1], df = a[2], ncp = a[3], p = pt(a[1], a[2], a[3])))

# --------------------------------------------------- differences, one per pair
plain <- function(d, coverage = 0.95, level = 0.95) {
  n <- length(d); s <- sd(d); m <- mean(d); z <- qnorm(1 - (1 - coverage) / 2); a <- (1 - level) / 2
  exact <- c(qnct(a, n - 1, z * sqrt(n)), qnct(1 - a, n - 1, z * sqrt(n))) / sqrt(n)     # Carkeet 2015
  se <- s * sqrt(1 / n + z^2 / (2 * (n - 1)))                                           # Bland & Altman 1999
  t <- t.test(d, conf.level = level)
  w <- shapiro.test(d)
  list(coverage = coverage, level = level, n = n, bias = m, sd = s, biasCi = num(t$conf.int), t = num(t$statistic), p = t$p.value,
    lower = m - z * s, upper = m + z * s, upperExact = m + exact * s, lowerExact = m - rev(exact) * s,
    upperApprox = m + z * s + c(-1, 1) * qt(1 - a, n - 1) * se, lowerApprox = m - z * s + c(-1, 1) * qt(1 - a, n - 1) * se,
    shapiro = w$p.value)
}
centiles <- function(d, coverage = 0.95, level = 0.95) {
  n <- length(d); x <- sort(d); a <- (1 - level) / 2
  ci <- function(p) { l <- qbinom(a, n, p); u <- qbinom(1 - a, n, p) + 1; if (l < 1 || u > n) NULL else c(x[l], x[u]) }
  p <- (1 - coverage) / 2
  list(coverage = coverage, level = level, lower = num(quantile(d, p)), median = median(d), upper = num(quantile(d, 1 - p)), lowerCi = ci(p), medianCi = ci(0.5), upperCi = ci(1 - p))
}
slope <- function(d, a, at, coverage = 0.95, level = 0.95) {
  f <- lm(d ~ a); s <- summary(f); n <- length(d); z <- qnorm(1 - (1 - coverage) / 2); q <- (1 - level) / 2
  ci <- predict(f, data.frame(a = at), interval = "confidence", level = level)
  h <- 1 / n + (at - mean(a))^2 / sum((a - mean(a))^2)
  k <- t(sapply(h, function(h) c(qnct(q, n - 2, z / sqrt(h)), qnct(1 - q, n - 2, z / sqrt(h))) * sqrt(h)))
  g <- lm(abs(resid(f)) ~ a); gs <- summary(g)
  spread <- z * sqrt(pi / 2) * predict(g, data.frame(a = at))
  list(intercept = num(coef(f)[1]), slope = num(coef(f)[2]), slopeCi = num(confint(f, level = level)[2, ]), p = s$coefficients[2, 4], sigma = s$sigma, at = at,
    line = num(ci[, 1]), lineLow = num(ci[, 2]), lineHigh = num(ci[, 3]), upper = num(ci[, 1]) + z * s$sigma, lower = num(ci[, 1]) - z * s$sigma,
    upperLow = num(ci[, 1]) + k[, 1] * s$sigma, upperHigh = num(ci[, 1]) + k[, 2] * s$sigma,
    spreadIntercept = num(coef(g)[1]), spreadSlope = num(coef(g)[2]), spreadP = gs$coefficients[2, 4], varyingUpper = num(ci[, 1]) + num(spread), varyingLower = num(ci[, 1]) - num(spread),
    shapiro = num(shapiro.test(resid(f))$p.value), shapiroScaled = num(shapiro.test(resid(f) / fitted(g))$p.value))
}
reliability <- function(x, y, level = 0.95) {
  icc <- ICC(cbind(x, y), conf.level = level)$results
  l <- CCC(x, y, conf.level = level)
  list(level = level, icc2 = num(icc[2, c(2, 7, 8)]), icc3 = num(icc[3, c(2, 7, 8)]), ccc = num(l$rho.c), cb = l$C.b, r = cor(x, y))
}
# Bootstrap of the varying limits: patients drawn with replacement.
bootLimits <- function(d, a, at, B = 20000) {
  n <- length(d); z <- qnorm(0.975) * sqrt(pi / 2)
  one <- function() { i <- sample.int(n, n, TRUE); X <- cbind(1, a[i]); f <- .lm.fit(X, d[i]); g <- .lm.fit(X, abs(f$residuals)); num(cbind(1, at) %*% (f$coefficients + z * g$coefficients)) }
  r <- replicate(B, one())
  apply(r, 1, quantile, c(0.025, 0.975))
}

# ------------------------------------------------------------------- the data
# Peak flow by two meters, twice each in 17 people (Bland & Altman, Lancet 1986;i:307-10, table 1).
pefr <- data.frame(
  w1 = c(494, 395, 516, 434, 476, 557, 413, 442, 650, 433, 417, 656, 267, 478, 178, 423, 427), w2 = c(490, 397, 512, 401, 470, 611, 415, 431, 638, 429, 420, 633, 275, 492, 165, 372, 421),
  m1 = c(512, 430, 520, 428, 500, 600, 364, 380, 658, 445, 432, 626, 260, 477, 259, 350, 451), m2 = c(525, 415, 508, 444, 500, 625, 460, 390, 642, 432, 420, 605, 227, 467, 268, 370, 443))
set.seed(1999)
truth <- runif(80, 40, 160)
trend <- data.frame(a = round(truth * 1.08 + rnorm(80, 0, 0.05 * truth), 1), b = round(truth + rnorm(80, 0, 0.05 * truth), 1))
big <- data.frame(a = round(rnorm(400, 50, 10), 2)); big$b <- round(big$a + rt(400, 5) - 0.4, 2)
few <- data.frame(a = c(5.1, 6.0, 7.7, 8.2, 9.9), b = c(5.0, 6.4, 7.1, 8.8, 9.6))

study <- function(x, y, at) {
  d <- x - y; m <- (x + y) / 2
  list(x = x, y = y, plain = plain(d), wide = plain(d, 0.99, 0.9), centiles = centiles(d), centiles80 = centiles(d, 0.8, 0.9), percent = plain(100 * d / m), percentOfA = plain(100 * d / x), ratio = plain(log(x / y)),
    slope = slope(d, m, at), reliability = reliability(x, y), reliability90 = reliability(x, y, 0.9))
}

# --------------------------------------------------- several pairs per subject
msq <- function(d, id) { t <- summary(aov(d ~ factor(id)))[[1]]; list(msb = t[1, 3], msw = t[2, 3], dfb = t[1, 1], dfw = t[2, 1]) }
# Zou 2013: the variances of the parts are put together with MOVER. parts: list of (weight, mean square, df).
mover <- function(parts, bias, seBias, coverage = 0.95, level = 0.95) {
  a <- (1 - level) / 2; z <- qnorm(1 - (1 - coverage) / 2)
  total <- sum(sapply(parts, function(p) p[1] * p[2]))
  L <- total - sqrt(sum(sapply(parts, function(p) (p[1] * p[2] * (1 - p[3] / qchisq(1 - a, p[3])))^2)))
  U <- total + sqrt(sum(sapply(parts, function(p) (p[1] * p[2] * (p[3] / qchisq(a, p[3]) - 1))^2)))
  s <- sqrt(total); q <- qnorm(1 - a)
  low <- sqrt((q * seBias)^2 + z^2 * (s - sqrt(max(0, L)))^2); high <- sqrt((q * seBias)^2 + z^2 * (sqrt(U) - s)^2)
  list(sd = s, upper = bias + z * s, lower = bias - z * s, upperCi = bias + z * s + c(-low, high), lowerCi = bias - z * s + c(-high, low))
}
varying <- function(d, id) {                                                             # Bland & Altman 2007, section 3
  m <- num(table(id)); n <- length(m); t <- msq(d, id)
  m0 <- (sum(m)^2 - sum(m^2)) / ((n - 1) * sum(m))
  means <- tapply(d, id, mean); bias <- mean(means); se <- sd(means) / sqrt(n)
  c(list(bias = bias, biasCi = bias + c(-1, 1) * qt(0.975, n - 1) * se, within = t$msw, between = (t$msb - t$msw) / m0, m0 = m0),
    mover(list(c(1 / m0, t$msb, n - 1), c(1 - 1 / m0, t$msw, sum(m) - n)), bias, se))
}
constant <- function(x, y, idx, idy) {                                                   # Bland & Altman 2007, section 2
  tx <- msq(x, idx); ty <- msq(y, idy); mx <- num(table(idx)); my <- num(table(idy)); n <- length(mx)
  means <- tapply(x, idx, mean) - tapply(y, idy, mean); bias <- mean(means); v <- var(num(means))
  c(list(bias = bias, sdMeans = sqrt(v), withinX = tx$msw, withinY = ty$msw, dfX = tx$dfw, dfY = ty$dfw),
    mover(list(c(1, v, n - 1), c(1 - mean(1 / mx), tx$msw, tx$dfw), c(1 - mean(1 / my), ty$msw, ty$dfw)), bias, sqrt(v / n)))
}
set.seed(2007)
m <- c(4, 3, 5, 2, 1, 4, 6, 3, 3, 5, 2, 4, 7, 3)
id <- rep(seq_along(m), m); centre <- rnorm(length(m), 5, 1)[id]
rep <- data.frame(id = id, x = round(centre + rnorm(length(id), 0, 0.5), 2)); rep$y <- round(rep$x + rnorm(length(m), 0.3, 0.5)[id] + rnorm(length(id), 0, 0.4), 2)
long <- function(a, b) c(rbind(a, b))
pairs <- list(id = rep(1:17, each = 2), x = long(pefr$w1, pefr$w2), y = long(pefr$m1, pefr$m2))
repeats <- function(s) { lone <- s$id; list(id = s$id, x = s$x, y = s$y, varying = varying(s$x - s$y, s$id), constant = constant(s$x, s$y, s$id, s$id)) }

pf <- study(pefr$w1, pefr$m1, c(200, 450, 650))
tr <- study(trend$a, trend$b, c(45, 100, 165))
set.seed(5); tr$bootstrap <- bootLimits(trend$a - trend$b, (trend$a + trend$b) / 2, c(45, 100, 165))
bg <- study(big$a, big$b, c(20, 50, 80))
fw <- study(few$a, few$b, c(5, 7.5, 10))
cat(toJSON(list(nct = nct, nctCdf = nctCdf, peakFlow = pf, trend = tr, big = bg, few = fw, peakFlowTwice = repeats(pairs), unbalanced = repeats(rep)), digits = NA, auto_unbox = TRUE, null = "null"))
