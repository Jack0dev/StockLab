package com.stocklab.infrastructure.repository;

import com.stocklab.domain.model.RiskLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface RiskLogRepository extends JpaRepository<RiskLog, Long> {
    List<RiskLog> findTop50ByOrderByCreatedAtDesc();
    long countByDecision(String decision);
}
